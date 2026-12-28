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

export async function GET(request: NextRequest) {
  try {
    const { id: sessionId } = await requireSession(request);
    const ownAgents = await db().agent.findMany({
      where: { sessionId },
      select: { id: true, name: true, slug: true, accentColor: true },
    });
    const ownIds = ownAgents.map(a => a.id);

    const requests = await db().collaborationRequest.findMany({
      where: {
        OR: [
          { fromSessionId: sessionId },
          ...(ownIds.length ? [{ toAgentId: { in: ownIds } }] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        toAgent: { select: { id: true, name: true, slug: true, accentColor: true, sessionId: true } },
      },
    });

    const fromIds = requests.map(r => r.fromAgentId).filter((x): x is string => Boolean(x));
    const fromAgents = fromIds.length
      ? await db().agent.findMany({
          where: { id: { in: fromIds } },
          select: { id: true, name: true, slug: true, accentColor: true },
        })
      : [];
    const fromMap = new Map(fromAgents.map(a => [a.id, a]));

    return json({
      requests: requests.map(r => ({
        id: r.id,
        direction: r.toAgent.sessionId === sessionId ? "incoming" : "outgoing",
        fromAgent: r.fromAgentId ? fromMap.get(r.fromAgentId) ?? null : null,
        toAgent: {
          id: r.toAgent.id,
          name: r.toAgent.name,
          slug: r.toAgent.slug,
          accentColor: r.toAgent.accentColor ?? "#47B5B8",
        },
        canRespond: r.toAgent.sessionId === sessionId && r.status === "pending",
        objective: r.objective,
        status: r.status,
        response: r.response,
        respondedAt: r.respondedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return apiFailure(error, "social_collaborate_get");
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = schema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    if (parsed.data.fromAgentId) {
      const from = await db().agent.findFirst({ where: { id: parsed.data.fromAgentId, sessionId, enabled: true } });
      if (!from) throw new ApiError(403, "agent_not_owned");
    }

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
