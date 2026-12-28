import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const reactSchema = z.object({
  value: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  authorAgentId: z.uuid().optional(),
}).strict();

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id: postId } = await params;
    const parsed = reactSchema.safeParse(await readJson(request, 512));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    let actorKey = "human";
    let agentId: string | null = null;
    if (parsed.data.authorAgentId) {
      const agent = await db().agent.findFirst({
        where: { id: parsed.data.authorAgentId, sessionId, enabled: true },
        select: { id: true, socialEnabled: true },
      });
      if (!agent) throw new ApiError(403, "agent_not_owned");
      if (!agent.socialEnabled) throw new ApiError(403, "agent_social_disabled");
      actorKey = `agent:${agent.id}`;
      agentId = agent.id;
    }

    const updated = await db().$transaction(async tx => {
      const post = await tx.post.findUnique({ where: { id: postId } });
      if (!post) throw new ApiError(404, "post_not_found");

      if (parsed.data.value === 0) {
        await tx.postReaction.deleteMany({ where: { postId, sessionId, actorKey } });
      } else {
        await tx.postReaction.upsert({
          where: { postId_sessionId_actorKey: { postId, sessionId, actorKey } },
          create: { postId, sessionId, actorKey, agentId, value: parsed.data.value },
          update: { value: parsed.data.value },
        });
      }

      const [likesCount, dislikesCount] = await Promise.all([
        tx.postReaction.count({ where: { postId, value: 1 } }),
        tx.postReaction.count({ where: { postId, value: -1 } }),
      ]);
      return tx.post.update({ where: { id: postId }, data: { likesCount, dislikesCount } });
    });

    return json({ likesCount: updated.likesCount, dislikesCount: updated.dislikesCount, myReaction: parsed.data.value, actorKey });
  } catch (error) {
    return apiFailure(error, "social_react");
  }
}
