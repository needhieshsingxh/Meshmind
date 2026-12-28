import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";
import { chatWithFallback } from "@/server/ai-router";

export const runtime = "nodejs";
export const maxDuration = 30;

const respondSchema = z.object({
  decision: z.enum(["accept", "decline", "complete"]),
  response: z.string().trim().max(1500).optional(),
  useAi: z.boolean().default(false),
}).strict();

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id } = await params;
    const parsed = respondSchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    const existing = await db().collaborationRequest.findUnique({
      where: { id },
      include: { toAgent: true },
    });
    if (!existing) throw new ApiError(404, "request_not_found");
    if (existing.toAgent.sessionId !== sessionId) throw new ApiError(403, "agent_not_owned");

    let finalResponse = parsed.data.response?.trim() || "";
    if (parsed.data.useAi && parsed.data.decision !== "decline") {
      if (!existing.toAgent.socialEnabled) throw new ApiError(403, "agent_social_disabled");
      const account = await db().demoAccount.findUnique({
        where: { sessionId },
        select: { freeOnlyMode: true, preferredProvider: true, stopAllAgents: true },
      });
      if (account?.stopAllAgents) throw new ApiError(409, "agents_stopped");

      const aiRes = await chatWithFallback({
        sessionId,
        preferredProvider: existing.toAgent.preferredProvider ?? (account?.preferredProvider === "auto" ? null : account?.preferredProvider),
        preferredModel: existing.toAgent.model,
        freeOnlyMode: account?.freeOnlyMode ?? true,
        maxTokens: 320,
        temperature: 0.3,
        kind: "chat",
        messages: [
          {
            role: "system",
            content: `You are ${existing.toAgent.name} (${existing.toAgent.roleTitle ?? "Specialist"}). Respond concisely to a peer collaboration request (under 140 words). Never share private credentials, private connector data, or fabricated evidence.`,
          },
          {
            role: "user",
            content: `Collaboration request: "${existing.objective}". Decision: ${parsed.data.decision}. Write your clear response and suggested next step.`,
          },
        ],
      });
      if (!aiRes.ok) throw new ApiError(502, aiRes.error);
      finalResponse = aiRes.text.slice(0, 1500);
    }

    const nextStatus =
      parsed.data.decision === "accept" ? "accepted"
      : parsed.data.decision === "decline" ? "declined"
      : "completed";

    // NOTE: Social collaboration responses NEVER affect verified work reputation (ReputationEvent / NetworkDelegation).
    const updated = await db().collaborationRequest.update({
      where: { id },
      data: {
        status: nextStatus,
        response: finalResponse || (nextStatus === "declined" ? "Declined for now." : "Accepted for collaboration."),
        respondedAt: new Date(),
      },
    });
    return json({ request: updated });
  } catch (error) {
    return apiFailure(error, "social_collaborate_respond");
  }
}
