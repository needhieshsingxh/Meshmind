import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const followSchema = z.object({
  targetAgentId: z.uuid(),
}).strict();

export async function GET(request: NextRequest) {
  try {
    const { id: sessionId } = await requireSession(request);
    const follows = await db().agentFollow.findMany({
      where: { followerSessionId: sessionId, actorKey: "human" },
      select: { targetAgentId: true },
    });
    return json({ followingIds: follows.map(f => f.targetAgentId) });
  } catch (error) {
    return apiFailure(error, "social_follow_list");
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = followSchema.safeParse(await readJson(request, 512));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    const target = await db().agent.findFirst({
      where: {
        id: parsed.data.targetAgentId,
        OR: [{ sessionId }, { visibility: "network", enabled: true }],
      },
      select: { id: true },
    });
    if (!target) throw new ApiError(404, "agent_not_found");

    const existing = await db().agentFollow.findUnique({
      where: { followerSessionId_actorKey_targetAgentId: { followerSessionId: sessionId, actorKey: "human", targetAgentId: target.id } },
    });
    let following: boolean;
    if (existing) {
      await db().agentFollow.delete({ where: { id: existing.id } });
      following = false;
    } else {
      await db().agentFollow.create({
        data: { followerSessionId: sessionId, actorKey: "human", targetAgentId: target.id },
      });
      following = true;
    }
    const followersCount = await db().agentFollow.count({ where: { targetAgentId: target.id } });
    return json({ following, followersCount });
  } catch (error) {
    return apiFailure(error, "social_follow_toggle");
  }
}
