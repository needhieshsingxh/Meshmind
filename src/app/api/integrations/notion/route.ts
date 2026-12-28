import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "@/server/db";
import { ApiError, requireBackendConfig } from "@/server/config";
import { apiFailure, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { encryptKey } from "@/domain/session-security";

export const runtime = "nodejs";

function isValidNotionRedirect(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    const localHttp = parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname);
    return (parsed.protocol === "https:" || localHttp)
      && parsed.pathname === "/api/integrations/notion/callback"
      && !parsed.search
      && !parsed.hash;
  } catch {
    return false;
  }
}

// Initiates one-click Notion Public OAuth 2.0 authorization (read-only usage enforced in Meshmind).
export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    const clientId = process.env.NOTION_OAUTH_CLIENT_ID?.trim();
    const clientSecret = process.env.NOTION_OAUTH_CLIENT_SECRET?.trim();
    const redirectUri = process.env.NOTION_OAUTH_REDIRECT_URI?.trim();
    const origin = (process.env.APP_ORIGIN ?? request.nextUrl.origin).replace(/\/$/, "");
    const redirectBack = (code: string) =>
      Response.redirect(`${origin}/workspace?tab=integrations&oauth=${encodeURIComponent(code)}&provider=notion`, 302);

    if (!clientId || !clientSecret || !redirectUri) {
      return request.headers.get("accept")?.includes("application/json")
        ? json({
          error: "notion_oauth_not_configured",
          message: "Configure NOTION_OAUTH_CLIENT_ID, NOTION_OAUTH_CLIENT_SECRET, and NOTION_OAUTH_REDIRECT_URI in your server environment to enable one-click Notion OAuth.",
        }, 503)
        : redirectBack("not_configured");
    }

    if (!isValidNotionRedirect(redirectUri)) {
      return redirectBack("redirect_uri_invalid");
    }

    const state = randomBytes(32).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    const nonce = randomBytes(16).toString("base64url");
    const keySecret = requireBackendConfig().keySecret;
    const codeVerifierEnc = encryptKey(nonce, `oauth:${session.id}:notion`, keySecret);

    await db().oAuthState.create({
      data: {
        stateHash,
        sessionId: session.id,
        provider: "notion",
        codeVerifierEnc,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      owner: "user",
      redirect_uri: redirectUri,
      state,
    });

    return Response.redirect(`https://api.notion.com/v1/oauth/authorize?${params.toString()}`, 302);
  } catch (error) {
    if (error instanceof ApiError) return apiFailure(error);
    return apiFailure(error, "notion_oauth_start");
  }
}
