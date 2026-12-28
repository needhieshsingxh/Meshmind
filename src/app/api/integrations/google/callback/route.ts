import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/server/db";
import { requireBackendConfig } from "@/server/config";
import { decryptKey, encryptKey } from "@/domain/session-security";
import { requireSession } from "@/server/sessions";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const origin = (process.env.APP_ORIGIN ?? request.nextUrl.origin).replace(/\/$/, "");
  const redirectBack = (status: string, provider = "google_drive") =>
    NextResponse.redirect(`${origin}/workspace?tab=connections&oauth=${encodeURIComponent(status)}&provider=${encodeURIComponent(provider)}`);

  try {
    const session = await requireSession(request);
    const code = request.nextUrl.searchParams.get("code");
    const state = request.nextUrl.searchParams.get("state");
    const errorParam = request.nextUrl.searchParams.get("error");
    if (errorParam || !code || !state) return redirectBack("denied");

    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
    const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
    if (!clientId || !clientSecret || !redirectUri) return redirectBack("not_configured");

    const stateHash = createHash("sha256").update(state).digest("hex");
    const record = await db().oAuthState.findFirst({
      where: { stateHash, sessionId: session.id, provider: { in: ["google_drive", "gmail"] }, expiresAt: { gt: new Date() } },
    });
    if (!record) return redirectBack("invalid_state");

    const provider = record.provider as "google_drive" | "gmail";
    // Consume state atomically (one-time use) so double callbacks cannot replay or 500.
    const consumed = await db().oAuthState.deleteMany({ where: { stateHash, sessionId: session.id } });
    if (consumed.count !== 1) return redirectBack("invalid_state", provider);
    const keySecret = requireBackendConfig().keySecret;
    const codeVerifier = decryptKey(record.codeVerifierEnc, `oauth:${session.id}:${provider}`, keySecret);

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: codeVerifier,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenRes.ok) return redirectBack("token_exchange_failed", provider);
    const tokenData = z.object({
      access_token: z.string().min(10),
      refresh_token: z.string().min(10).optional(),
      scope: z.string().optional(),
      expires_in: z.number().optional(),
    }).safeParse(await tokenRes.json());

    const requiredScope = provider === "gmail" ? "gmail.readonly" : "drive.readonly";
    if (!tokenData.success || !tokenData.data.scope?.includes(requiredScope)) {
      return redirectBack("scope_mismatch", provider);
    }

    const existing = await db().connection.findFirst({ where: { sessionId: session.id, provider } });
    const connId = existing?.id ?? randomUUID();
    const tokenExpiresAt = tokenData.data.expires_in
      ? new Date(Date.now() + Math.max(60, tokenData.data.expires_in) * 1000)
      : null;
    const encryptedToken = encryptKey(tokenData.data.access_token, `conn:${session.id}:${connId}`, keySecret);
    const encryptedRefreshToken = tokenData.data.refresh_token
      ? encryptKey(tokenData.data.refresh_token, `conn-ref:${session.id}:${connId}`, keySecret)
      : undefined;
    if (existing) {
      await db().connection.update({
        where: { id: existing.id },
        data: {
          encryptedToken,
          hasToken: true,
          ...(encryptedRefreshToken ? { encryptedRefreshToken } : {}),
          ...(tokenExpiresAt ? { tokenExpiresAt } : {}),
          enabled: true,
          authorizedForMissions: true,
          status: "connected",
          lastTestedAt: new Date(),
          lastStatus: "oauth_connected",
        },
      });
    } else {
      await db().connection.create({
        data: {
          id: connId,
          sessionId: session.id,
          name: provider === "gmail" ? "Gmail (Read-only)" : "Google Drive (Read-only)",
          description: provider === "gmail"
            ? "OAuth 2.0 PKCE read-only Gmail inbox connection (never sends or deletes)."
            : "OAuth 2.0 PKCE read-only Drive files API connection.",
          kind: "api",
          provider,
          url: provider === "gmail"
            ? "https://gmail.googleapis.com/gmail/v1/users/me/messages"
            : "https://www.googleapis.com/drive/v3/files",
          authType: "bearer",
          encryptedToken,
          hasToken: true,
          ...(encryptedRefreshToken ? { encryptedRefreshToken } : {}),
          ...(tokenExpiresAt ? { tokenExpiresAt } : {}),
          permissions: ["read"],
          enabled: true,
          authorizedForMissions: true,
          status: "connected",
          lastTestedAt: new Date(),
          lastStatus: "oauth_connected",
        },
      });
    }
    return redirectBack("connected", provider);
  } catch {
    return redirectBack("failed");
  }
}
