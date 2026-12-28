import type { NextRequest } from "next/server";
import { productAccountInput } from "@/domain/product";
import { productAccountSession } from "@/server/accounts";
import { currentSession, revokeSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { apiFailure, enforceOrigin, json, readJson, setSessionCookie } from "@/server/http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    enforceOrigin(req);
    const parsed = productAccountInput.safeParse(await readJson(req));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    if (parsed.data.action === "recover" || parsed.data.action === "resend") {
      const result = await productAccountSession(parsed.data);
      return json(result, 202);
    }

    const existing = await currentSession(req);
    if (parsed.data.action === "signup" && existing?.account?.kind === "product") {
      throw new ApiError(409, "end_session_first");
    }

    const session = await productAccountSession(parsed.data);
    if (session.pending) return json({ pending: true }, 202);

    // Cleanly revoke any prior demo or switched session without forcing manual cookie clearing.
    if (existing && (existing.account?.kind !== "product" || (parsed.data.action === "login" && parsed.data.switchSession !== false))) {
      await revokeSession(existing.id);
    }

    const res = json({ authenticated: true, kind: "product", expiresAt: session.expiresAt });
    setSessionCookie(res, session.token, session.expiresAt);
    return res;
  } catch (error) {
    return apiFailure(error, "product-auth");
  }
}
