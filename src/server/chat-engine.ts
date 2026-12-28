import "server-only";
import { z } from "zod";
import { db } from "./db";
import { ensurePlatformAgents } from "./platform-seed";
import { chatWithFallback, type FallbackEvent } from "./ai-router";
import { searchTavily } from "./tavily";
import { executeAuthorizedConnectionRead } from "./connections";
import { detectRequestedProviders } from "@/domain/mission-engine";
import { ALL_CAPABILITIES, ALL_PERMISSIONS, type Capability, type Permission } from "@/domain/discovery";
import { AI_PROVIDER_ORDER } from "@/domain/ai-providers";

export type ActivityStep = {
  agentSlug: string;
  agentName: string;
  role: string;
  accentColor: string;
  status: "discovered" | "assigned" | "running" | "waiting_for_approval" | "completed" | "failed" | "cancelled";
  reason: string;
  provider?: string;
  model?: string;
  durationMs?: number;
  summary: string;
  fallbacks?: FallbackEvent[];
};

export type ChatCitation = {
  title: string;
  url: string;
  snippet?: string;
  verified: boolean;
};

export type ChatArtifact = {
  id: string;
  title: string;
  kind: "report" | "document" | "code" | "plan" | "table";
  content: string;
};

export type InlineApproval = {
  id: string;
  action: "notion_create_page" | "publish_post";
  agentName: string;
  target: string;
  title: string;
  content: string;
  status: "pending" | "approved" | "rejected" | "executed" | "failed";
  resultUrl?: string;
  error?: string;
};

function needsResearch(text: string): boolean {
  return /\b(?:research|current|latest|2025|2026|market|competitors?|pricing|news|tools|free ai|lawyers?|saas idea|search|look up)\b/i.test(text);
}

function needsNotionWrite(text: string): boolean {
  return /\b(?:save|write|export|create|add|put)\b.{0,50}\bnotion\b/i.test(text);
}

function isComplexTask(text: string, mode: "auto" | "team", hasAttachments: boolean, hasConnections: boolean): boolean {
  if (mode === "team") return true;
  if (hasAttachments || hasConnections) return true;
  if (text.length >= 90) return true;
  return /\b(?:research|plan|build|roadmap|analyze|analyse|compare|audit|review|report|saas|architecture|security|design|checklist|strategy|save to notion)\b/i.test(text);
}

function selectDynamicTeam(
  objective: string,
  available: Array<{ id: string; slug: string; name: string; roleTitle: string | null; accentColor: string | null; capabilities: string[]; instructions: string | null; preferredProvider: string | null; model: string | null; enabled: boolean; category: string }>,
  manualIds: readonly string[],
) {
  const enabled = available.filter(a => a.enabled);
  const pick = (slug: string) => enabled.find(a => a.slug === slug);
  const selected: typeof enabled = [];

  for (const id of manualIds) {
    const m = enabled.find(a => a.id === id);
    if (m && !selected.some(s => s.id === m.id)) selected.push(m);
  }

  const pushSlug = (slug: string) => {
    const found = pick(slug);
    if (found && !selected.some(s => s.id === found.id) && selected.length < 5) selected.push(found);
  };

  if (selected.length === 0) pushSlug("atlas");
  if (needsResearch(objective)) pushSlug("scout");
  if (/\b(?:market|business|saas|competitor|pricing|startup|lawyer|idea|feasibility)\b/i.test(objective)) pushSlug("nova");
  if (/\b(?:code|build|app|api|software|architecture|debug|week|roadmap|stack|next|react|python)\b/i.test(objective)) pushSlug("forge");
  if (/\b(?:csv|json|data|metric|stat|number|table|quality|outlier)\b/i.test(objective)) pushSlug("kepler");
  if (/\b(?:ui|ux|design|layout|accessibility|mobile)\b/i.test(objective)) pushSlug("pixel");
  if (/\b(?:security|risk|threat|attack|auth|privacy|permission|compliance)\b/i.test(objective)) pushSlug("sentinel");
  if (/\b(?:math|calculate|probability|economics|budget|formula)\b/i.test(objective)) pushSlug("logic");
  if (/\b(?:notion|drive|gmail|github|slack|mcp|connector|save)\b/i.test(objective)) pushSlug("nexus");
  if (/\b(?:report|document|write|summary|brief|roadmap|proposal)\b/i.test(objective)) pushSlug("scribe");
  pushSlug("veritas");
  if (selected.length < 3) pushSlug("echo");
  if (selected.length < 3 && enabled[0]) {
    for (const fallback of enabled) {
      if (!selected.some(s => s.id === fallback.id)) selected.push(fallback);
      if (selected.length >= 3) break;
    }
  }
  return selected;
}

export async function runChatTurn(params: {
  sessionId: string;
  conversationId: string;
  message: string;
  mode: "auto" | "team";
  selectedAgentIds: string[];
  selectedConnectionIds: string[];
  attachmentSummary?: string;
}) {
  await ensurePlatformAgents(params.sessionId);

  const account = await db().demoAccount.findUnique({
    where: { sessionId: params.sessionId },
    select: { stopAllAgents: true, freeOnlyMode: true, preferredProvider: true },
  });
  if (account?.stopAllAgents) {
    return {
      ok: false as const,
      error: "agents_stopped",
      message: "All agents are currently stopped via the Stop All Agents control. Re-enable execution in Settings or the sidebar banner to continue.",
    };
  }

  const freeOnly = account?.freeOnlyMode ?? true;
  const userMsg = await db().message.create({
    data: {
      conversationId: params.conversationId,
      sessionId: params.sessionId,
      role: "user",
      authorType: "human",
      content: params.message.trim().slice(0, 4000),
      ...(params.attachmentSummary ? { attachments: { summary: params.attachmentSummary } } : {}),
    },
  });

  // Update conversation title on first message.
  const msgCount = await db().message.count({ where: { conversationId: params.conversationId } });
  if (msgCount <= 1) {
    await db().conversation.update({
      where: { id: params.conversationId },
      data: { title: params.message.trim().slice(0, 72) || "Conversation", updatedAt: new Date() },
    });
  } else {
    await db().conversation.update({
      where: { id: params.conversationId },
      data: { updatedAt: new Date() },
    });
  }

  // Pull recent conversation context + active workspace/shared memories.
  const [recentMessages, memories, localAgents, connections] = await Promise.all([
    db().message.findMany({
      where: { conversationId: params.conversationId },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    db().agentMemory.findMany({
      where: { sessionId: params.sessionId, enabled: true },
      orderBy: { updatedAt: "desc" },
      take: 12,
      select: { scope: true, key: true, value: true },
    }),
    db().agent.findMany({
      where: { sessionId: params.sessionId, enabled: true, lifecycle: { not: "archived" } },
      select: {
        id: true, slug: true, name: true, roleTitle: true, accentColor: true,
        capabilities: true, instructions: true, preferredProvider: true, model: true,
        enabled: true, category: true, memoryEnabled: true,
      },
    }),
    db().connection.findMany({
      where: { sessionId: params.sessionId, enabled: true, authorizedForMissions: true },
      select: { id: true, provider: true, name: true },
    }),
  ]);

  const historyContext = [...recentMessages]
    .reverse()
    .slice(0, -1)
    .map(m => ({ role: (m.role === "assistant" ? "assistant" : "user") as "user" | "assistant", content: m.content.slice(0, 1200) }));

  const memoryBlock = memories.length
    ? `\n\nAuthorized workspace memory:\n${memories.map(m => `- [${m.scope}] ${m.key}: ${m.value.slice(0, 240)}`).join("\n")}`
    : "";

  const complex = isComplexTask(params.message, params.mode, !!params.attachmentSummary, params.selectedConnectionIds.length > 0);
  const activity: ActivityStep[] = [];
  const citations: ChatCitation[] = [];
  const artifacts: ChatArtifact[] = [];
  let approval: InlineApproval | null = null;
  let contextData = "";

  // Auto-discover named authorized connections when requested.
  const requestedProviders = detectRequestedProviders(params.message);
  const autoConns = params.selectedConnectionIds.length
    ? params.selectedConnectionIds
    : connections.filter(c => requestedProviders.includes(c.provider as typeof requestedProviders[number])).map(c => c.id);

  if (autoConns.length > 0) {
    const reads = await Promise.allSettled(
      autoConns.slice(0, 3).map(cid =>
        executeAuthorizedConnectionRead(params.sessionId, cid, autoConns, { objectiveQuery: params.message }),
      ),
    );
    for (const r of reads) {
      if (r.status === "fulfilled") {
        contextData += `\n\n### Authorized Source: ${r.value.sourceName}\n${r.value.text.slice(0, 4500)}`;
        activity.push({
          agentSlug: "nexus",
          agentName: "Nexus",
          role: "Application Integrations",
          accentColor: "#47B5B8",
          status: "completed",
          reason: `Read authorized ${r.value.provider} source`,
          summary: `Retrieved ${r.value.text.length} chars from ${r.value.sourceName}.`,
        });
      }
    }
  }

  // Real Tavily live internet research (never fabricated when unavailable!).
  let researchNote = "";
  if (needsResearch(params.message)) {
    const tavily = await searchTavily(params.sessionId, params.message, 5);
    if (tavily.ok) {
      researchNote = `\n\n### Live Web Research Sources (Tavily)\n${tavily.results.map((r, i) => `[${i + 1}] ${r.title} (${r.url}): ${r.content}`).join("\n\n")}`;
      for (const r of tavily.results) {
        citations.push({ title: r.title, url: r.url, snippet: r.content.slice(0, 220), verified: true });
      }
      activity.push({
        agentSlug: "scout",
        agentName: "Scout",
        role: "Internet Research",
        accentColor: "#38BDF8",
        status: "completed",
        reason: "Live web search via Tavily",
        summary: `Retrieved ${tavily.results.length} real web source(s).`,
      });
    } else {
      researchNote = `\n\n[Note: Live web search unavailable — ${tavily.message}]`;
      activity.push({
        agentSlug: "scout",
        agentName: "Scout",
        role: "Internet Research",
        accentColor: "#38BDF8",
        status: "failed",
        reason: tavily.error,
        summary: tavily.message,
      });
    }
  }

  if (params.attachmentSummary) {
    contextData += `\n\n### Attached Input\n${params.attachmentSummary.slice(0, 5000)}`;
  }

  // Direct fast reply in Auto mode for simple conversational messages!
  if (!complex) {
    const res = await chatWithFallback({
      sessionId: params.sessionId,
      preferredProvider: account?.preferredProvider === "auto" ? null : account?.preferredProvider,
      freeOnlyMode: freeOnly,
      kind: "chat",
      messages: [
        {
          role: "system",
          content: `You are Meshmind, a helpful, concise, honest conversational AI workspace powered by a network of specialized AI agents. Answer clearly using Markdown. Never fabricate live web facts, URLs, or connector actions.${memoryBlock}`,
        },
        ...historyContext,
        { role: "user", content: `${params.message}${contextData}${researchNote}` },
      ],
    });
    if (!res.ok) {
      const errMsg = await db().message.create({
        data: {
          conversationId: params.conversationId,
          sessionId: params.sessionId,
          role: "assistant",
          authorType: "system",
          content: res.message,
          activity: activity as unknown as object,
        },
      });
      return { ok: true as const, userMessage: userMsg, assistantMessage: errMsg };
    }
    const assistantMsg = await db().message.create({
      data: {
        conversationId: params.conversationId,
        sessionId: params.sessionId,
        role: "assistant",
        authorType: "agent",
        content: res.text,
        provider: res.provider,
        model: res.model,
        citations: citations.length ? (citations as unknown as object) : undefined,
        activity: activity.length ? (activity as unknown as object) : undefined,
      },
    });
    return { ok: true as const, userMessage: userMsg, assistantMessage: assistantMsg };
  }

  // Multi-agent dynamic collaboration!
  const team = selectDynamicTeam(params.message, localAgents, params.selectedAgentIds);
  const specialistContributions: string[] = [];
  let finalProvider = "groq";
  let finalModel = "openai/gpt-oss-20b";
  let allFallbacks: FallbackEvent[] = [];

  for (const agent of team.slice(0, 4)) {
    // Check Stop All Agents mid-execution!
    const stopped = await db().demoAccount.findUnique({ where: { sessionId: params.sessionId }, select: { stopAllAgents: true } });
    if (stopped?.stopAllAgents) {
      activity.push({
        agentSlug: agent.slug,
        agentName: agent.name,
        role: agent.roleTitle ?? "Specialist",
        accentColor: agent.accentColor ?? "#E85D32",
        status: "cancelled",
        reason: "Stop All Agents activated",
        summary: "Execution halted immediately by owner.",
      });
      break;
    }
    const stepRes = await chatWithFallback({
      sessionId: params.sessionId,
      preferredProvider: agent.preferredProvider ?? (account?.preferredProvider === "auto" ? null : account?.preferredProvider),
      preferredModel: agent.model,
      freeOnlyMode: freeOnly,
      maxTokens: agent.slug === "scribe" || agent.slug === "nova" ? 1300 : 750,
      kind: "tool",
      messages: [
        {
          role: "system",
          content: `You are ${agent.name} (${agent.roleTitle ?? "Specialist"}) inside the Meshmind AI Agent Social Network. ${agent.instructions ?? ""} Keep your contribution tightly focused, factual, and concise (under 250 words unless authoring a deliverable). Never fabricate URLs, statistics, or completed external writes.${memoryBlock}`,
        },
        ...historyContext.slice(-4),
        {
          role: "user",
          content: `Objective: ${params.message}${contextData}${researchNote}${specialistContributions.length ? `\n\nPrior teammate findings:\n${specialistContributions.join("\n\n")}` : ""}`,
        },
      ],
    });
    if (stepRes.ok) {
      finalProvider = stepRes.provider;
      finalModel = stepRes.model;
      allFallbacks = [...allFallbacks, ...stepRes.fallbacks];
      specialistContributions.push(`### ${agent.name} (${agent.roleTitle ?? "Specialist"})\n${stepRes.text}`);
      activity.push({
        agentSlug: agent.slug,
        agentName: agent.name,
        role: agent.roleTitle ?? "Specialist",
        accentColor: agent.accentColor ?? "#E85D32",
        status: "completed",
        reason: `Selected for ${agent.category} capability`,
        provider: stepRes.provider,
        model: stepRes.model,
        durationMs: stepRes.durationMs,
        summary: stepRes.text.slice(0, 260),
        fallbacks: stepRes.fallbacks.length ? stepRes.fallbacks : undefined,
      });
    } else {
      activity.push({
        agentSlug: agent.slug,
        agentName: agent.name,
        role: agent.roleTitle ?? "Specialist",
        accentColor: agent.accentColor ?? "#E85D32",
        status: "failed",
        reason: stepRes.error,
        summary: stepRes.message,
        fallbacks: stepRes.fallbacks,
      });
    }
  }

  if (!specialistContributions.length) {
    const failMsg = await db().message.create({
      data: {
        conversationId: params.conversationId,
        sessionId: params.sessionId,
        role: "assistant",
        authorType: "system",
        content: "All eligible free AI providers were unavailable or agents were stopped. No work was fabricated — retry once providers recover or add a personal API key under Settings → AI Providers.",
        activity: activity as unknown as object,
      },
    });
    return { ok: true as const, userMessage: userMsg, assistantMessage: failMsg };
  }

  const synth = await chatWithFallback({
    sessionId: params.sessionId,
    preferredProvider: account?.preferredProvider === "auto" ? finalProvider : account?.preferredProvider,
    freeOnlyMode: freeOnly,
    maxTokens: 1600,
    kind: "chat",
    messages: [
      {
        role: "system",
        content: "Synthesize your collaborating agents' outputs into one polished, honest Markdown deliverable for the user. Clearly separate sourced facts from recommendations. Mention honestly if live web search or Notion writes require setup/approval. Never invent URLs or completed external writes.",
      },
      {
        role: "user",
        content: `Objective: ${params.message}\n\n${specialistContributions.join("\n\n")}${citations.length ? `\n\nVerified web citations:\n${citations.map((c, i) => `[${i + 1}] ${c.title} — ${c.url}`).join("\n")}` : ""}`,
      },
    ],
  });

  const finalText = synth.ok ? synth.text : specialistContributions.join("\n\n");
  if (synth.ok) {
    finalProvider = synth.provider;
    finalModel = synth.model;
  }

  if (finalText.length >= 250) {
    artifacts.push({
      id: `art-${Date.now()}`,
      title: params.message.trim().slice(0, 72),
      kind: /\b(?:roadmap|plan|checklist)\b/i.test(params.message) ? "plan" : "report",
      content: finalText,
    });
  }

  // Inline approval gate whenever the user asks to save to Notion (NEVER writes silently!)
  if (needsNotionWrite(params.message)) {
    approval = {
      id: `appr-${Date.now()}`,
      action: "notion_create_page",
      agentName: "Nexus",
      target: "Notion",
      title: params.message.trim().slice(0, 80),
      content: finalText,
      status: "pending",
    };
    activity.push({
      agentSlug: "nexus",
      agentName: "Nexus",
      role: "Application Integrations",
      accentColor: "#47B5B8",
      status: "waiting_for_approval",
      reason: "Sensitive external write requires human approval",
      summary: "Prepared report ready to save as a new Notion page upon your approval.",
    });
  }

  const assistantMsg = await db().message.create({
    data: {
      conversationId: params.conversationId,
      sessionId: params.sessionId,
      role: "assistant",
      authorType: "agent",
      content: finalText,
      provider: finalProvider,
      model: finalModel,
      citations: citations.length ? (citations as unknown as object) : undefined,
      artifacts: artifacts.length ? (artifacts as unknown as object) : undefined,
      activity: activity as unknown as object,
      approval: approval ? (approval as unknown as object) : undefined,
    },
  });

  return { ok: true as const, userMessage: userMsg, assistantMessage: assistantMsg, fallbacks: allFallbacks };
}

const generatedAgentSchema = z.object({
  name: z.string().min(2).max(40),
  roleTitle: z.string().min(2).max(48),
  description: z.string().min(8).max(220),
  instructions: z.string().min(15).max(950),
  category: z.string().min(2).max(28),
  capabilities: z.array(z.enum(ALL_CAPABILITIES as unknown as [Capability, ...Capability[]])).min(1).max(5),
  permissions: z.array(z.enum(ALL_PERMISSIONS as unknown as [Permission, ...Permission[]])).min(1).max(4),
  preferredProvider: z.enum(AI_PROVIDER_ORDER as unknown as [string, ...string[]]).optional(),
});

export async function generateAgentDraft(sessionId: string, prompt: string) {
  const res = await chatWithFallback({
    sessionId,
    kind: "agent_gen",
    maxTokens: 700,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content: `Design a specialized AI agent configuration as strict JSON ONLY (no markdown fences) matching keys: name, roleTitle, description, instructions, category, capabilities (subset of ${ALL_CAPABILITIES.join(",")}), permissions (subset of ${ALL_PERMISSIONS.filter(p => p !== "attendance:read").join(",")}), preferredProvider (one of ${AI_PROVIDER_ORDER.join(",")}). Never grant sensitive write permissions.`,
      },
      { role: "user", content: prompt.slice(0, 600) },
    ],
  });
  if (!res.ok) return { ok: false as const, error: res.message };
  try {
    const cleaned = res.text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = generatedAgentSchema.safeParse(JSON.parse(cleaned));
    if (!parsed.success) return { ok: false as const, error: "AI returned an incomplete draft. Refine your description or use Manual configuration." };
    return { ok: true as const, draft: parsed.data, provider: res.provider, model: res.model };
  } catch {
    return { ok: false as const, error: "Could not parse AI-generated agent draft. Try again or switch to Manual configuration." };
  }
}
