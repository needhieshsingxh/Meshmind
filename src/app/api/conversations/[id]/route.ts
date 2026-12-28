import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const patchSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  mode: z.enum(["auto", "team"]).optional(),
  selectedAgentIds: z.array(z.uuid()).max(6).optional(),
  selectedConnectionIds: z.array(z.uuid()).max(5).optional(),
}).strict();

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: sessionId } = await requireSession(request);
    const { id } = await params;
    const conversation = await db().conversation.findFirst({
      where: { id, sessionId },
      include: { messages: { orderBy: { createdAt: "asc" }, take: 120 } },
    });
    if (!conversation) throw new ApiError(404, "conversation_not_found");
    return json({ conversation });
  } catch (error) {
    return apiFailure(error, "conversation_get");
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id } = await params;
    const parsed = patchSchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const existing = await db().conversation.findFirst({ where: { id, sessionId } });
    if (!existing) throw new ApiError(404, "conversation_not_found");
    const conversation = await db().conversation.update({
      where: { id },
      data: {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.mode !== undefined ? { mode: parsed.data.mode } : {}),
        ...(parsed.data.selectedAgentIds !== undefined ? { selectedAgentIds: parsed.data.selectedAgentIds } : {}),
        ...(parsed.data.selectedConnectionIds !== undefined ? { selectedConnectionIds: parsed.data.selectedConnectionIds } : {}),
      },
    });
    return json({ conversation });
  } catch (error) {
    return apiFailure(error, "conversation_patch");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id } = await params;
    const existing = await db().conversation.findFirst({ where: { id, sessionId } });
    if (!existing) throw new ApiError(404, "conversation_not_found");
    await db().conversation.delete({ where: { id } });
    return json({ ok: true });
  } catch (error) {
    return apiFailure(error, "conversation_delete");
  }
}
