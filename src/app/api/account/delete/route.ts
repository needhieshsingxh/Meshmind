import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, clearSessionCookie, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { deleteFullProductAccount } from "@/server/accounts";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const body = z.object({
      confirm: z.literal("DELETE"),
      workspaceOnly: z.boolean().optional(),
    }).strict().safeParse(await readJson(request));
    if (!body.success) throw new ApiError(400, "confirmation_required");

    const result = await deleteFullProductAccount(session.id, !!body.data.workspaceOnly);
    const res = json({ ok: true, ...result });
    clearSessionCookie(res);
    return res;
  } catch (error) {
    return apiFailure(error, "delete_account");
  }
}
