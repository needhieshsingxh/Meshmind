import type { NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { createRun, listRuns } from "@/server/runs";
import { resolveEffectiveGroq } from "@/server/provider-keys";
import { missionInputSchema } from "@/domain/mission";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { id } = await requireSession(request);
    const groq = await resolveEffectiveGroq(id);
    return json({
      runs: await listRuns(id),
      live: { enabled: !!groq, model: groq?.model ?? null, source: groq?.source ?? "none" },
    });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id } = await requireSession(request);
    const input = missionInputSchema.safeParse(await readJson(request, 24_000));
    if (!input.success) throw new ApiError(400, "invalid_request");
    return json({ run: await createRun(id, input.data) }, 201);
  } catch (error) {
    return apiFailure(error);
  }
}
