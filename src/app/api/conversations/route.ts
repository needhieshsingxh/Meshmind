import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const createSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  mode: z.enum(["auto", "team"]).default("auto"),
  selectedAgentIds: z.array(z.uuid()).max(6).default([]),
  selectedConnectionIds: z.array(z.uuid()).max(5).default([]),
}).strict();

export async function GET(request: NextRequest) {
  try {
    const { id: sessionId } = await requireSession(request);
    const conversations = await db().conversation.findMany({
      where: { sessionId },
      orderBy: { updatedAt: "desc" },
      take: 60,
      include: { _count: { select: { messages: true } } },
    });
    return json({ conversations });
  } catch (error) {
    return apiFailure(error, "conversations_list");
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = createSchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const conversation = await db().conversation.create({
      data: {
        sessionId,
        title: parsed.data.title ?? "New conversation",
        mode: parsed.data.mode,
        selectedAgentIds: parsed.data.selectedAgentIds,
        selectedConnectionIds: parsed.data.selectedConnectionIds,
      },
    });
    return json({ conversation }, 201);
  } catch (error) {
    return apiFailure(error, "conversations_create");
  }
}
