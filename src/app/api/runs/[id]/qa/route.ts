import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/server/config";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { askRunQuestion } from "@/server/runs";

export const runtime = "nodejs";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const runId = z.uuid().safeParse((await context.params).id);
    const body = z.object({ question: z.string().trim().min(2).max(300), lang: z.enum(["en", "hi"]).default("en") }).strict().safeParse(await readJson(request));
    if (!runId.success || !body.success) throw new ApiError(400, "invalid_request");
    const entry = await askRunQuestion(session.id, runId.data, body.data.question, body.data.lang);
    return json({ entry }, 201);
  } catch (error) {
    return apiFailure(error);
  }
}
