import type { NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { createRun, listRuns } from "@/server/runs";
import { z } from "zod";
import { ApiError } from "@/server/config";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  try { const { id } = await requireSession(request); return json({ runs: await listRuns(id) }); }
  catch (error) { return apiFailure(error); }
}
export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id } = await requireSession(request);
    if (!z.object({}).strict().safeParse(await readJson(request)).success) throw new ApiError(400, "invalid_request");
    return json({ run: await createRun(id) }, 201);
  } catch (error) { return apiFailure(error); }
}
