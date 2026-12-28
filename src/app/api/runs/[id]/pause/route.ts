import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/server/config";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { pauseRun, resumeRun } from "@/server/runs";

export const runtime = "nodejs";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const runId = z.uuid().safeParse((await context.params).id);
    const body = z.object({ action: z.enum(["pause", "resume"]) }).strict().safeParse(await readJson(request));
    if (!runId.success || !body.success) throw new ApiError(400, "invalid_request");
    const run = body.data.action === "pause"
      ? await pauseRun(session.id, runId.data)
      : await resumeRun(session.id, runId.data);
    return json({ run });
  } catch (error) {
    return apiFailure(error);
  }
}
