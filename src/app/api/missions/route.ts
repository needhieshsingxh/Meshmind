import type { NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireApiOrSession } from "@/server/sessions";
import { createGeneralMission } from "@/server/runs";
import { generalMissionInputSchema, TOOL_REGISTRY, executionBudgets, missionLabels } from "@/domain/mission-engine";
import { MISSION_TEMPLATES } from "@/domain/mission-templates";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    await requireApiOrSession(request, "missions:read");
    const tools = Object.values(TOOL_REGISTRY).map(tool => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      requiredCapability: tool.requiredCapability,
      requiredPermission: tool.requiredPermission,
      readOnly: tool.readOnly,
    }));
    return json({
      templates: MISSION_TEMPLATES,
      tools,
      executionBudgets,
      missionLabels,
    });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireApiOrSession(request, "missions:run");
    if (!auth.viaApiKey) enforceOrigin(request);
    // Bounded at 180 KB JSON payload to accommodate up to 5 sanitized documents (max 60 KB text / 300 rows).
    const raw = await readJson(request, 180_000);
    const parsed = generalMissionInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, "invalid_request");
    }
    const run = await createGeneralMission(auth.sessionId, parsed.data);
    return json({ run }, 201);
  } catch (error) {
    return apiFailure(error, "create_mission");
  }
}
