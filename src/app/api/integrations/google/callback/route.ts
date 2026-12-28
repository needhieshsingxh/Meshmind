import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/server/db";
import { requireBackendConfig } from "@/server/config";
import { decryptKey, encryptKey } from "@/domain/session-security";
import { requireSession } from "@/server/sessions";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
  const redirectBack = (status: string) => NextResponse.redirect(`${origin}/workspace?tab=integrations&oauth=${encodeURIComponent(status)}`);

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
      where: { stateHash, sessionId: session.id, provider: "google_drive", expiresAt: { gt: new Date() } },
    });
    if (!record) return redirectBack("invalid_state");

    // Consume state immediately (one-time use)
    await db().oAuthState.delete({ where: { stateHash } });
    const keySecret = requireBackendConfig().keySecret;
    const codeVerifier = decryptKey(record.codeVerifierEnc, `oauth:${session.id}:google_drive`, keySecret);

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

    if (!tokenRes.ok) return redirectBack("token_exchange_failed");
    const tokenData = z.object({
      access_token: z.string().min(10),
      scope: z.string().optional(),
      expires_in: z.number().optional(),
    }).safeParse(await tokenRes.json());

    if (!tokenData.success || !tokenData.data.scope?.includes("drive.readonly")) {
      return redirectBack("scope_mismatch");
    }

    const connId = randomUUID();
    await db().connection.create({
      data: {
        id: connId,
        sessionId: session.id,
        name: "Google Drive (Read-only)",
        description: "OAuth 2.0 PKCE read-only Drive files API connection.",
        kind: "api",
        url: "https://www.googleapis.com/drive/v3/files",
        authType: "bearer",
        encryptedToken: encryptKey(tokenData.data.access_token, `conn:${session.id}:${connId}`, keySecret),
        hasToken: true,
        permissions: ["read"],
        enabled: true,
        authorizedForMissions: false,
        lastTestedAt: new Date(),
        lastStatus: "oauth_connected",
      },
    });
    return redirectBack("connected");
  } catch {
    return redirectBack("failed");
  }
}
