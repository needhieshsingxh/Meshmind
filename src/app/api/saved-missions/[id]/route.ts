import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { deleteSavedMission, duplicateSavedMission, savedMissionSchema, updateSavedMission } from "@/server/runs";

export const runtime = "nodejs";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const id = z.uuid().safeParse((await context.params).id);
    const body = savedMissionSchema.partial().safeParse(await readJson(request, 12_000));
    if (!id.success || !body.success) throw new ApiError(400, "invalid_request");
    return json({ savedMission: await updateSavedMission(session.id, id.data, body.data) });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const id = z.uuid().safeParse((await context.params).id);
    const body = z.object({ action: z.literal("duplicate") }).strict().safeParse(await readJson(request));
    if (!id.success || !body.success) throw new ApiError(400, "invalid_request");
    return json({ savedMission: await duplicateSavedMission(session.id, id.data) }, 201);
  } catch (error) {
    return apiFailure(error);
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const id = z.uuid().safeParse((await context.params).id);
    if (!id.success) throw new ApiError(400, "invalid_request");
    await deleteSavedMission(session.id, id.data);
    return json({ ok: true });
  } catch (error) {
    return apiFailure(error);
  }
}
