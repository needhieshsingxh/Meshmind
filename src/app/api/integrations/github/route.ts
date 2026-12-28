import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { requireBackendConfig } from "@/server/config";
import { encryptKey } from "@/domain/session-security";

export const runtime = "nodejs";

function githubOAuthConfig() {
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim() || "";
  const redirectUri = process.env.GITHUB_OAUTH_REDIRECT_URI?.trim() || "";
  return { clientId, clientSecret, redirectUri, configured: Boolean(clientId && clientSecret && redirectUri) };
}

export async function GET(request: NextRequest) {
  try {
    const { id: sessionId } = await requireSession(request);
    const cfg = githubOAuthConfig();
    if (request.nextUrl.searchParams.get("action") === "status") {
      return json({ configured: cfg.configured, redirectUri: cfg.redirectUri || null });
    }
    enforceOrigin(request);
    if (!cfg.configured) {
      return json({ error: "github_oauth_not_configured" }, 503);
    }
    const rawState = randomBytes(24).toString("base64url");
    const stateHash = createHash("sha256").update(rawState).digest("hex");
    const keySecret = requireBackendConfig().keySecret;
    await db().oAuthState.create({
      data: {
        stateHash,
        sessionId,
        provider: "github",
        codeVerifierEnc: encryptKey("github-oauth", `oauth:${sessionId}:${stateHash}`, keySecret),
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    const authorize = new URL("https://github.com/login/oauth/authorize");
    authorize.searchParams.set("client_id", cfg.clientId);
    authorize.searchParams.set("redirect_uri", cfg.redirectUri);
    authorize.searchParams.set("scope", "read:user repo");
    authorize.searchParams.set("state", rawState);
    return NextResponse.redirect(authorize.href);
  } catch (error) {
    return apiFailure(error, "github_oauth_start");
  }
}
