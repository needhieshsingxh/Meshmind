import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const schema = z.object({
  toAgentId: z.uuid(),
  objective: z.string().trim().min(5).max(1000),
  fromAgentId: z.uuid().optional(),
}).strict();

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = schema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const target = await db().agent.findFirst({
      where: { id: parsed.data.toAgentId, OR: [{ sessionId }, { visibility: "network", enabled: true }] },
      select: { id: true },
    });
    if (!target) throw new ApiError(404, "agent_not_found");
    const req = await db().collaborationRequest.create({
      data: {
        fromSessionId: sessionId,
        fromAgentId: parsed.data.fromAgentId ?? null,
        toAgentId: target.id,
        objective: parsed.data.objective,
        status: "pending",
      },
    });
    return json({ request: req }, 201);
  } catch (error) {
    return apiFailure(error, "social_collaborate");
  }
}
