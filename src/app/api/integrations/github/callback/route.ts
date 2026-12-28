import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/server/db";
import { requireBackendConfig } from "@/server/config";
import { encryptKey } from "@/domain/session-security";
import { effectiveOrigin } from "@/domain/backend-config";

export const runtime = "nodejs";

function backToConnections(request: NextRequest, query: string) {
  const origin = effectiveOrigin(process.env, process.env.NODE_ENV) || request.nextUrl.origin;
  return NextResponse.redirect(`${origin}/workspace?tab=connections&${query}`);
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")?.trim();
  const rawState = request.nextUrl.searchParams.get("state")?.trim();
  if (!code || !rawState) return backToConnections(request, "oauth=error&provider=github");

  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GITHUB_OAUTH_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) {
    return backToConnections(request, "oauth_error=github_not_configured");
  }

  const stateHash = createHash("sha256").update(rawState).digest("hex");
  const record = await db().oAuthState.findUnique({ where: { stateHash } });
  if (!record || record.provider !== "github" || record.expiresAt <= new Date()) {
    return backToConnections(request, "oauth_error=github_invalid_state");
  }
  const consumed = await db().oAuthState.deleteMany({ where: { stateHash, expiresAt: { gt: new Date() } } });
  if (consumed.count !== 1) return backToConnections(request, "oauth_error=github_replayed_state");

  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    const parsed = z.object({ access_token: z.string().min(10) }).safeParse(await tokenRes.json());
    if (!tokenRes.ok || !parsed.success) {
      return backToConnections(request, "oauth_error=github_token_exchange_failed");
    }
    const token = parsed.data.access_token;
    const keySecret = requireBackendConfig().keySecret;
    const existing = await db().connection.findFirst({ where: { sessionId: record.sessionId, provider: "github" } });
    const connId = existing?.id ?? randomUUID();
    const encryptedToken = encryptKey(token, `conn:${record.sessionId}:${connId}`, keySecret);

    if (existing) {
      await db().connection.update({
        where: { id: existing.id },
        data: { encryptedToken, hasToken: true, enabled: true, authorizedForMissions: true, status: "connected", lastStatus: "oauth_connected", lastTestedAt: new Date() },
      });
    } else {
      await db().connection.create({
        data: {
          id: connId,
          sessionId: record.sessionId,
          name: "GitHub",
          description: "Connected via GitHub OAuth (repos, files, commits, PRs, issues)",
          kind: "api",
          provider: "github",
          url: "https://api.github.com/user/repos",
          authType: "bearer",
          encryptedToken,
          hasToken: true,
          permissions: ["read"],
          enabled: true,
          authorizedForMissions: true,
          status: "connected",
          lastStatus: "oauth_connected",
          lastTestedAt: new Date(),
        },
      });
    }
    await db().connectionActivity.create({
      data: { sessionId: record.sessionId, connectionId: connId, kind: "github", action: "oauth_connected", target: "api.github.com", outcome: "success", detail: "GitHub OAuth completed" },
    });
    return backToConnections(request, "oauth=connected&provider=github");
  } catch {
    return backToConnections(request, "oauth=error&provider=github");
  }
}
