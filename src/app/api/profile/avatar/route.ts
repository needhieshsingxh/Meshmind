import type { NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { updateProfileAvatar } from "@/server/accounts";
import { MAX_AVATAR_BYTES, validateAvatarBuffer } from "@/domain/product";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const ct = request.headers.get("content-type") ?? "";
    if (!ct.toLowerCase().includes("multipart/form-data")) throw new ApiError(415, "multipart_required");
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "file_required");
    if (file.size === 0 || file.size > MAX_AVATAR_BYTES) throw new ApiError(413, "avatar_too_large");
    const buffer = new Uint8Array(await file.arrayBuffer());
    let validated;
    try {
      validated = validateAvatarBuffer(buffer, file.type);
    } catch (err) {
      return json({ error: "invalid_avatar", message: err instanceof Error ? err.message : "Invalid image." }, 400);
    }
    const profile = await updateProfileAvatar(session.id, validated.dataUrl);
    return json({ profile });
  } catch (error) {
    return apiFailure(error, "upload_avatar");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const profile = await updateProfileAvatar(session.id, null);
    return json({ profile });
  } catch (error) {
    return apiFailure(error);
  }
}
