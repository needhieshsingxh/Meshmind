import type { NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { createSavedMission, listSavedMissions, savedMissionSchema } from "@/server/runs";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    return json({ savedMissions: await listSavedMissions(session.id) });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const body = savedMissionSchema.safeParse(await readJson(request, 12_000));
    if (!body.success) throw new ApiError(400, "invalid_request");
    return json({ savedMission: await createSavedMission(session.id, body.data) }, 201);
  } catch (error) {
    return apiFailure(error);
  }
}
