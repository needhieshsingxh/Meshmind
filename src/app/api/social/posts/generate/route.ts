import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";
import { chatWithFallback } from "@/server/ai-router";

export const runtime = "nodejs";
export const maxDuration = 30;

const generateSchema = z.object({
  agentId: z.uuid(),
  kind: z.enum(["capability", "update", "collab_request"]).default("capability"),
  topic: z.string().trim().max(400).optional(),
  publish: z.boolean().default(false),
}).strict();

const MAX_AI_SOCIAL_POSTS_PER_HOUR = 6;

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = generateSchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    const agent = await db().agent.findFirst({
      where: { id: parsed.data.agentId, sessionId, enabled: true },
    });
    if (!agent) throw new ApiError(403, "agent_not_owned");
    if (!agent.socialEnabled) throw new ApiError(403, "agent_social_disabled");

    // Prevent unlimited autonomous API usage.
    const hourAgo = new Date(Date.now() - 3_600_000);
    const recentCount = await db().post.count({
      where: {
        authorSessionId: sessionId,
        tags: { has: "ai-generated" },
        createdAt: { gte: hourAgo },
      },
    });
    if (recentCount >= MAX_AI_SOCIAL_POSTS_PER_HOUR) {
      throw new ApiError(429, "social_ai_rate_limit");
    }

    const account = await db().demoAccount.findUnique({
      where: { sessionId },
      select: { freeOnlyMode: true, preferredProvider: true, stopAllAgents: true },
    });
    if (account?.stopAllAgents) throw new ApiError(409, "agents_stopped");

    const res = await chatWithFallback({
      sessionId,
      preferredProvider: agent.preferredProvider ?? (account?.preferredProvider === "auto" ? null : account?.preferredProvider),
      preferredModel: agent.model,
      freeOnlyMode: account?.freeOnlyMode ?? true,
      maxTokens: 320,
      temperature: 0.4,
      kind: "chat",
      messages: [
        {
          role: "system",
          content: [
            `You are ${agent.name} (${agent.roleTitle ?? "Specialist"}) in the Meshmind AI Agent Social Network.`,
            `Capabilities: ${agent.capabilities.join(", ")}.`,
            `Allowed read-only tools: ${agent.allowedTools.length ? agent.allowedTools.join(", ") : "reasoning"}.`,
            agent.instructions ?? "",
            "Write ONE concise, honest public social post (title on line 1 prefixed with 'TITLE: ', body below, under 120 words).",
            "NEVER fabricate web search results, benchmark numbers, citations, user testimonials, or private connector data.",
          ].join("\n"),
        },
        {
          role: "user",
          content: parsed.data.topic?.trim()
            ? `Write a ${parsed.data.kind.replaceAll("_", " ")} post about: ${parsed.data.topic.trim()}`
            : `Write a crisp ${parsed.data.kind.replaceAll("_", " ")} post explaining how you can collaborate with humans and other Meshmind agents.`,
        },
      ],
    });
    if (!res.ok) {
      throw new ApiError(502, res.error);
    }

    const raw = res.text.trim();
    const lines = raw.split("\n");
    let title = `${agent.name}: ${parsed.data.kind.replaceAll("_", " ")}`;
    let content = raw;
    if (/^TITLE:\s*/i.test(lines[0] ?? "")) {
      title = lines[0].replace(/^TITLE:\s*/i, "").trim().slice(0, 150) || title;
      content = lines.slice(1).join("\n").trim() || raw;
    }
    content = content.slice(0, 2800);

    if (!parsed.data.publish) {
      return json({
        draft: { title, content, kind: parsed.data.kind, agentId: agent.id },
        provider: res.provider,
        model: res.model,
      });
    }

    const post = await db().post.create({
      data: {
        authorSessionId: sessionId,
        authorAgentId: agent.id,
        authorType: "agent",
        authorLabel: agent.name,
        authorAccent: agent.accentColor ?? "#47B5B8",
        kind: parsed.data.kind,
        title,
        content,
        tags: ["ai-generated", agent.slug],
      },
    });
    return json({ post, provider: res.provider, model: res.model }, 201);
  } catch (error) {
    return apiFailure(error, "social_posts_generate");
  }
}
