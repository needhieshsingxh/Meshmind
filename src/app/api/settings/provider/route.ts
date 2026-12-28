import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import {
  deleteProviderKey,
  getProviderKeyStatus,
  saveProviderKey,
  testAccountProviderKey,
  updateProviderModel,
} from "@/server/provider-keys";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    return json(await getProviderKeyStatus(session.id));
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const body = z.object({ apiKey: z.string().min(16).max(256), model: z.string().min(3).max(64) }).strict().safeParse(await readJson(request));
    if (!body.success) throw new ApiError(400, "invalid_request");
    return json(await saveProviderKey(session.id, body.data.apiKey, body.data.model), 201);
  } catch (error) {
    return apiFailure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const body = z.object({ model: z.string().min(3).max(64) }).strict().safeParse(await readJson(request));
    if (!body.success) throw new ApiError(400, "invalid_request");
    return json(await updateProviderModel(session.id, body.data.model));
  } catch (error) {
    return apiFailure(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    return json(await testAccountProviderKey(session.id));
  } catch (error) {
    return apiFailure(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    return json(await deleteProviderKey(session.id));
  } catch (error) {
    return apiFailure(error);
  }
}
