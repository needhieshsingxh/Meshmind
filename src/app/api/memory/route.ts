import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const saveSchema = z.object({
  id: z.uuid().optional(),
  scope: z.enum(["agent", "shared"]).default("shared"),
  agentId: z.uuid().nullable().optional(),
  key: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(2000),
  enabled: z.boolean().default(true),
}).strict();

export async function GET(request: NextRequest) {
  try {
    const { id: sessionId } = await requireSession(request);
    const items = await db().agentMemory.findMany({
      where: { sessionId },
      orderBy: { updatedAt: "desc" },
      take: 80,
    });
    return json({ memories: items });
  } catch (error) {
    return apiFailure(error, "memory_list");
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = saveSchema.safeParse(await readJson(request, 4096));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    if (parsed.data.agentId) {
      const owned = await db().agent.findFirst({ where: { id: parsed.data.agentId, sessionId }, select: { id: true } });
      if (!owned) throw new ApiError(403, "agent_not_owned");
    }
    const item = parsed.data.id
      ? await db().agentMemory.updateMany({
          where: { id: parsed.data.id, sessionId },
          data: { key: parsed.data.key, value: parsed.data.value, scope: parsed.data.scope, enabled: parsed.data.enabled },
        }).then(() => db().agentMemory.findFirst({ where: { id: parsed.data.id, sessionId } }))
      : await db().agentMemory.create({
          data: {
            sessionId,
            agentId: parsed.data.scope === "agent" ? (parsed.data.agentId ?? null) : null,
            scope: parsed.data.scope,
            key: parsed.data.key,
            value: parsed.data.value,
            enabled: parsed.data.enabled,
          },
        });
    return json({ memory: item }, 201);
  } catch (error) {
    return apiFailure(error, "memory_save");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const id = request.nextUrl.searchParams.get("id");
    if (id) {
      await db().agentMemory.deleteMany({ where: { id, sessionId } });
    } else {
      await db().agentMemory.deleteMany({ where: { sessionId } });
    }
    return json({ ok: true });
  } catch (error) {
    return apiFailure(error, "memory_delete");
  }
}
