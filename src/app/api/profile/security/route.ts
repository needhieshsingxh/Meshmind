import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { changeProductEmail, changeProductPassword, resetPasswordWithRecoveryToken } from "@/server/accounts";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("email"),
    currentPassword: z.string().min(12).max(128),
    newEmail: z.email().max(254),
  }).strict(),
  z.object({
    action: z.literal("password"),
    currentPassword: z.string().min(12).max(128),
    newPassword: z.string().min(12).max(128),
  }).strict(),
  z.object({
    action: z.literal("recover_complete"),
    accessToken: z.string().min(20).max(4096),
    newPassword: z.string().min(12).max(128),
  }).strict(),
]);

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const parsed = schema.safeParse(await readJson(request, 6144));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    if (parsed.data.action === "recover_complete") {
      return json(await resetPasswordWithRecoveryToken(parsed.data.accessToken, parsed.data.newPassword));
    }
    const session = await requireSession(request);
    if (parsed.data.action === "email") {
      return json(await changeProductEmail(session.id, parsed.data.currentPassword, parsed.data.newEmail));
    }
    return json(await changeProductPassword(session.id, parsed.data.currentPassword, parsed.data.newPassword));
  } catch (error) {
    return apiFailure(error, "profile_security");
  }
}
