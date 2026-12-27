import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/server/config";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { cancelRun } from "@/server/runs";
export const runtime = "nodejs";
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const runId = z.uuid().safeParse((await context.params).id);
    if (!runId.success || !z.object({}).strict().safeParse(await readJson(request)).success) throw new ApiError(400, "invalid_request");
    return json({ run: await cancelRun(session.id, runId.data) });
  } catch (error) { return apiFailure(error); }
}
