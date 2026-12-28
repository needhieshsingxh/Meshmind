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
  const redirectBack = (status: string) =>
    NextResponse.redirect(`${origin}/workspace?tab=connections&oauth=${encodeURIComponent(status)}&provider=notion`);

  try {
    const session = await requireSession(request);
    const code = request.nextUrl.searchParams.get("code");
    const state = request.nextUrl.searchParams.get("state");
    const errorParam = request.nextUrl.searchParams.get("error");
    if (errorParam || !code || !state) return redirectBack("denied");

    const clientId = process.env.NOTION_OAUTH_CLIENT_ID?.trim();
    const clientSecret = process.env.NOTION_OAUTH_CLIENT_SECRET?.trim();
    const redirectUri = process.env.NOTION_OAUTH_REDIRECT_URI?.trim();
    if (!clientId || !clientSecret || !redirectUri) return redirectBack("not_configured");

    const stateHash = createHash("sha256").update(state).digest("hex");
    const record = await db().oAuthState.findFirst({
      where: { stateHash, sessionId: session.id, provider: "notion", expiresAt: { gt: new Date() } },
    });
    if (!record) return redirectBack("invalid_state");

    // Consume state atomically (one-time use) so double callbacks cannot replay or 500.
    const consumed = await db().oAuthState.deleteMany({ where: { stateHash, sessionId: session.id } });
    if (consumed.count !== 1) return redirectBack("invalid_state");

    const keySecret = requireBackendConfig().keySecret;
    // Validate encrypted state payload integrity bound to this session & provider.
    decryptKey(record.codeVerifierEnc, `oauth:${session.id}:notion`, keySecret);

    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const tokenRes = await fetch("https://api.notion.com/v1/oauth/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenRes.ok) return redirectBack("token_exchange_failed");
    const parsed = z.object({
      access_token: z.string().min(10),
      workspace_name: z.string().nullable().optional(),
      workspace_id: z.string().nullable().optional(),
      bot_id: z.string().nullable().optional(),
    }).safeParse(await tokenRes.json());

    if (!parsed.success) return redirectBack("token_exchange_failed");

    const label = parsed.data.workspace_name?.trim()
      ? `Notion (${parsed.data.workspace_name.trim().slice(0, 48)})`
      : "Notion (OAuth)";
    const existing = await db().connection.findFirst({ where: { sessionId: session.id, provider: "notion" } });
    const connId = existing?.id ?? randomUUID();
    const encryptedToken = encryptKey(parsed.data.access_token, `conn:${session.id}:${connId}`, keySecret);
    if (existing) {
      await db().connection.update({
        where: { id: existing.id },
        data: {
          name: label,
          encryptedToken,
          hasToken: true,
          enabled: true,
          authorizedForMissions: true,
          status: "connected",
          lastTestedAt: new Date(),
          lastStatus: "oauth_connected",
          metadata: {
            authMethod: "oauth",
            workspaceName: parsed.data.workspace_name ?? null,
            workspaceId: parsed.data.workspace_id ?? null,
          },
        },
      });
    } else {
      await db().connection.create({
        data: {
          id: connId,
          sessionId: session.id,
          name: label,
          description: "Notion public OAuth connection (enforced read-only by Meshmind policy until approved writes exist).",
          kind: "api",
          provider: "notion",
          url: "https://api.notion.com/v1/search",
          authType: "bearer",
          encryptedToken,
          hasToken: true,
          permissions: ["read"],
          enabled: true,
          authorizedForMissions: true,
          status: "connected",
          lastTestedAt: new Date(),
          lastStatus: "oauth_connected",
          metadata: {
            authMethod: "oauth",
            workspaceName: parsed.data.workspace_name ?? null,
            workspaceId: parsed.data.workspace_id ?? null,
          },
        },
      });
    }
    return redirectBack("connected");
  } catch {
    return redirectBack("failed");
  }
}
