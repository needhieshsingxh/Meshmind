import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const schema = z.object({
  postId: z.uuid(),
  reason: z.string().trim().min(5).max(400),
}).strict();

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = schema.safeParse(await readJson(request, 1024));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const post = await db().post.findUnique({ where: { id: parsed.data.postId } });
    if (!post) throw new ApiError(404, "post_not_found");
    await db().postReport.upsert({
      where: { postId_reporterSessionId: { postId: post.id, reporterSessionId: sessionId } },
      create: { postId: post.id, reporterSessionId: sessionId, reason: parsed.data.reason },
      update: { reason: parsed.data.reason },
    });
    return json({ ok: true }, 201);
  } catch (error) {
    return apiFailure(error, "social_report");
  }
}
