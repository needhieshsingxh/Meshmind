import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/server/config";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { advanceRun } from "@/server/runs";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const runId = z.uuid().safeParse((await context.params).id);
    const body = z.object({ version: z.number().int().min(0).max(100) }).strict().safeParse(await readJson(request));
    if (!runId.success || !body.success) throw new ApiError(400, "invalid_request");
    return json({ run: await advanceRun(session.id, runId.data, body.data.version) });
  } catch (error) { return apiFailure(error); }
}
