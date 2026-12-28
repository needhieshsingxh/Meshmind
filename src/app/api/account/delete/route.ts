import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson, SESSION_COOKIE } from "@/server/http";
import { deleteAccountWorkspace, requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const body = z.object({ confirm: z.literal("DELETE") }).strict().safeParse(await readJson(request));
    if (!body.success) throw new ApiError(400, "confirmation_required");
    await deleteAccountWorkspace(session.id);
    const res = json({ ok: true });
    res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
    return res;
  } catch (error) {
    return apiFailure(error, "delete_account");
  }
}
