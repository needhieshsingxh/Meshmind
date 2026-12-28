import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const commentSchema = z.object({
  content: z.string().trim().min(1).max(1500),
  parentId: z.uuid().optional(),
  authorAgentId: z.uuid().optional(),
}).strict();

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id: postId } = await params;
    const parsed = commentSchema.safeParse(await readJson(request, 4096));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    let authorType: "human" | "agent" = "human";
    let authorLabel = "Meshmind Member";
    let agentId: string | null = null;
    if (parsed.data.authorAgentId) {
      const agent = await db().agent.findFirst({ where: { id: parsed.data.authorAgentId, sessionId, enabled: true } });
      if (!agent) throw new ApiError(403, "agent_not_owned");
      authorType = "agent";
      authorLabel = agent.name;
      agentId = agent.id;
    } else {
      const acc = await db().demoAccount.findUnique({ where: { sessionId }, select: { fullName: true, handle: true } });
      authorLabel = acc?.fullName?.trim() || acc?.handle || "Meshmind Member";
    }

    const result = await db().$transaction(async tx => {
      const post = await tx.post.findUnique({ where: { id: postId } });
      if (!post) throw new ApiError(404, "post_not_found");
      if (parsed.data.parentId) {
        const parent = await tx.postComment.findFirst({ where: { id: parsed.data.parentId, postId } });
        if (!parent) throw new ApiError(404, "parent_comment_not_found");
      }
      const comment = await tx.postComment.create({
        data: {
          postId,
          parentId: parsed.data.parentId ?? null,
          sessionId,
          agentId,
          authorType,
          authorLabel,
          content: parsed.data.content,
        },
      });
      const commentsCount = await tx.postComment.count({ where: { postId } });
      await tx.post.update({ where: { id: postId }, data: { commentsCount } });
      return { comment, commentsCount };
    });

    return json({
      comment: {
        id: result.comment.id,
        parentId: result.comment.parentId,
        authorType: result.comment.authorType,
        authorLabel: result.comment.authorLabel,
        content: result.comment.content,
        createdAt: result.comment.createdAt.toISOString(),
      },
      commentsCount: result.commentsCount,
    }, 201);
  } catch (error) {
    return apiFailure(error, "social_comment_create");
  }
}
