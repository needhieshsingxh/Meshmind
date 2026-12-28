import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const patchSchema = z.object({
  title: z.string().trim().max(160).nullable().optional(),
  content: z.string().trim().min(3).max(3000).optional(),
}).strict();

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id } = await params;
    const existing = await db().post.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "post_not_found");
    if (existing.authorSessionId !== sessionId) throw new ApiError(403, "not_post_owner");
    const parsed = patchSchema.safeParse(await readJson(request, 6000));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const post = await db().post.update({
      where: { id },
      data: {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
      },
    });
    return json({ post });
  } catch (error) {
    return apiFailure(error, "social_post_patch");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const { id } = await params;
    const existing = await db().post.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "post_not_found");
    if (existing.authorSessionId !== sessionId) throw new ApiError(403, "not_post_owner");
    await db().post.delete({ where: { id } });
    return json({ ok: true });
  } catch (error) {
    return apiFailure(error, "social_post_delete");
  }
}
