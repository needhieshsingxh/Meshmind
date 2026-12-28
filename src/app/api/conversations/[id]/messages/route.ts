import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";
import { runChatTurn } from "@/server/chat-engine";

export const runtime = "nodejs";
export const maxDuration = 60;

const sendSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  mode: z.enum(["auto", "team"]).optional(),
  selectedAgentIds: z.array(z.uuid()).max(6).optional(),
  selectedConnectionIds: z.array(z.uuid()).max(5).optional(),
  attachmentSummary: z.string().max(12_000).optional(),
}).strict();

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id } = await params;
    const conv = await db().conversation.findFirst({ where: { id, sessionId } });
    if (!conv) throw new ApiError(404, "conversation_not_found");

    const parsed = sendSchema.safeParse(await readJson(request, 20_000));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    const result = await runChatTurn({
      sessionId,
      conversationId: conv.id,
      message: parsed.data.content,
      mode: parsed.data.mode ?? (conv.mode === "team" ? "team" : "auto"),
      selectedAgentIds: parsed.data.selectedAgentIds ?? conv.selectedAgentIds,
      selectedConnectionIds: parsed.data.selectedConnectionIds ?? conv.selectedConnectionIds,
      attachmentSummary: parsed.data.attachmentSummary,
    });
    if (!result.ok) {
      throw new ApiError(409, result.error);
    }
    return json(result, 201);
  } catch (error) {
    return apiFailure(error, "chat_turn");
  }
}
