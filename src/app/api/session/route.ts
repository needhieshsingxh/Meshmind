import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/server/config";
import { apiFailure, clearSessionCookie, enforceOrigin, json, readJson, SESSION_COOKIE, setSessionCookie } from "@/server/http";
import { accountsAvailable, authAdminDeleteAvailable, productAccountsAvailable } from "@/server/accounts";
import { createGuest, currentSession, extendProductSession, revokeSession } from "@/server/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const rawCookie = request.cookies.get(SESSION_COOKIE)?.value;
    const session = await currentSession(request);
    let expiresAt = session?.expiresAt ?? null;
    if (session && session.account?.kind === "product") {
      expiresAt = await extendProductSession(session.id, session.expiresAt);
    }
    const profile = session?.account ? {
      fullName: session.account.fullName,
      email: session.account.email,
      emailVerifiedAt: session.account.emailVerifiedAt?.toISOString() ?? null,
      avatarData: session.account.avatarData,
      handle: session.account.handle,
      kind: session.account.kind as "demo" | "product",
      createdAt: session.account.createdAt.toISOString(),
      needsProfileCompletion: session.account.kind === "product" && !session.account.fullName,
      authDeleteAvailable: authAdminDeleteAvailable(),
    } : null;

    const response = json({
      authenticated: !!session,
      expiresAt,
      accountEnabled: accountsAvailable(),
      productEnabled: productAccountsAvailable(),
      kind: session?.account?.kind ?? (session ? "demo" : null),
      publicDemo: process.env.MESHMIND_PUBLIC_DEMO_ENABLED === "true",
      voiceEnabled: !!process.env.GROQ_API_KEY?.trim() && process.env.GROQ_VOICE_ENABLED !== "false",
      profile,
    });
    // Always clear stale/expired/invalid cookies automatically so users never get stuck!
    if (rawCookie && !session) {
      clearSessionCookie(response);
    }
    return response;
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const parsed = z.object({ accessCode: z.string().max(256), switchSession: z.boolean().optional() }).strict().safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const current = await currentSession(request);
    if (current) {
      if (current.account?.kind === "product" && !parsed.data.switchSession) {
        throw new ApiError(409, "end_session_first");
      }
      if (current.account?.kind === "product" && parsed.data.switchSession) {
        await revokeSession(current.id);
      } else {
        return json({ authenticated: true, expiresAt: current.expiresAt });
      }
    }
    const guest = await createGuest(parsed.data.accessCode);
    const response = json({ authenticated: true, expiresAt: guest.expiresAt }, 201);
    setSessionCookie(response, guest.token, guest.expiresAt);
    return response;
  } catch (error) {
    return apiFailure(error);
  }
}
