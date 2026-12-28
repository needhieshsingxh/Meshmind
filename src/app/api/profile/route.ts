import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { getProfileDto, updateProfileName } from "@/server/accounts";
import { fullNameField } from "@/domain/product";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    const profile = await getProfileDto(session.id);
    return json({ profile });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const body = z.object({ fullName: fullNameField }).strict().safeParse(await readJson(request));
    if (!body.success) throw new ApiError(400, "invalid_request");
    const profile = await updateProfileName(session.id, body.data.fullName);
    return json({ profile });
  } catch (error) {
    return apiFailure(error);
  }
}
