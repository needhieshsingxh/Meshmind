import type { NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { createApiKey, createApiKeySchema, listApiKeys } from "@/server/api-keys";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    return json({ apiKeys: await listApiKeys(session.id) });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const parsed = createApiKeySchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const created = await createApiKey(session.id, parsed.data);
    return json(created, 201);
  } catch (error) {
    return apiFailure(error, "create_api_key");
  }
}
