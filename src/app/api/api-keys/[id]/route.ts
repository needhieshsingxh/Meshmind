import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { revokeApiKey } from "@/server/api-keys";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const id = z.uuid().safeParse((await context.params).id);
    if (!id.success) throw new ApiError(400, "invalid_api_key_id");
    await revokeApiKey(session.id, id.data);
    return json({ revoked: true });
  } catch (error) {
    return apiFailure(error, "revoke_api_key");
  }
}
