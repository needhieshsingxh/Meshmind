import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "@/server/db";
import { ApiError, requireBackendConfig } from "@/server/config";
import { apiFailure, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { encryptKey } from "@/domain/session-security";

export const runtime = "nodejs";

const GOOGLE_SCOPES = {
  google_drive: "https://www.googleapis.com/auth/drive.readonly",
  gmail: "https://www.googleapis.com/auth/gmail.readonly",
} as const;

// Initiates read-only Google Drive or Gmail OAuth 2.0 PKCE authorization.
// Returns 503 setup instructions honestly if credentials are missing.
export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    const requested = request.nextUrl.searchParams.get("provider");
    const provider: keyof typeof GOOGLE_SCOPES = requested === "gmail" ? "gmail" : "google_drive";
    const scope = GOOGLE_SCOPES[provider];

    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
    const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim();

    const origin = (process.env.APP_ORIGIN ?? request.nextUrl.origin).replace(/\/$/, "");
    const redirectBack = (code: string) =>
      Response.redirect(`${origin}/workspace?tab=integrations&oauth=${encodeURIComponent(code)}&provider=${encodeURIComponent(provider)}`, 302);

    if (!clientId || !clientSecret || !redirectUri) {
      return request.headers.get("accept")?.includes("application/json")
        ? json({
          error: "google_oauth_not_configured",
          provider,
          message: `Configure GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI in your server environment to enable ${provider === "gmail" ? "Gmail" : "Google Drive"} read-only OAuth.`,
          requiredScopes: [scope],
        }, 503)
        : redirectBack("not_configured");
    }

    let parsedRedirect: URL;
    try {
      parsedRedirect = new URL(redirectUri);
      const localHttp = parsedRedirect.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsedRedirect.hostname);
      if ((!localHttp && parsedRedirect.protocol !== "https:") || parsedRedirect.pathname !== "/api/integrations/google/callback" || parsedRedirect.search || parsedRedirect.hash) {
        return redirectBack("redirect_uri_invalid");
      }
    } catch {
      return redirectBack("redirect_uri_invalid");
    }

    const state = randomBytes(32).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
    const keySecret = requireBackendConfig().keySecret;
    const codeVerifierEnc = encryptKey(codeVerifier, `oauth:${session.id}:${provider}`, keySecret);

    await db().oAuthState.create({
      data: {
        stateHash,
        sessionId: session.id,
        provider,
        codeVerifierEnc,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent",
    });

    return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, 302);
  } catch (error) {
    if (error instanceof ApiError) return apiFailure(error);
    return apiFailure(error, "google_oauth_start");
  }
}
