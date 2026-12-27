import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/server/config";
import { apiFailure, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { getRun } from "@/server/runs";
export const runtime = "nodejs";
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession(request);
    const parsed = z.uuid().safeParse((await context.params).id);
    if (!parsed.success) throw new ApiError(400, "invalid_run_id");
    return json({ run: await getRun(session.id, parsed.data) });
  } catch (error) { return apiFailure(error); }
}
