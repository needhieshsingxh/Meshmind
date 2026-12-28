import "server-only";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { db } from "./db";
import { ApiError, requireBackendConfig } from "./config";
import { SESSION_COOKIE } from "./http";
import { constantTimeCode, encryptKey, newToken, tokenHash } from "@/domain/session-security";
import { verifyInboundApiKey, type ApiKeyScope } from "./api-keys";
import { agentFixture } from "@/fixtures/agents";
import type { Prisma } from "../generated/prisma/client";

export const DEMO_SESSION_HOURS = 8;
export const PRODUCT_SESSION_DAYS = 7;
const MAX_SESSIONS_PER_HOUR = 20;

export async function currentSession(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const hash = token ? tokenHash(token) : null;
  if (!hash) return null;
  return db().demoSession.findFirst({
    where: { tokenHash: hash, expiresAt: { gt: new Date() } },
    select: {
      id: true,
      expiresAt: true,
      account: {
        select: {
          kind: true,
          authUserId: true,
          handle: true,
          fullName: true,
          email: true,
          emailVerifiedAt: true,
          avatarData: true,
          profileCompletedAt: true,
          createdAt: true,
        },
      },
    },
  });
}

export async function extendProductSession(sessionId: string, currentExpiresAt: Date) {
  const fiveDaysMs = 5 * 24 * 3600000;
  if (currentExpiresAt.getTime() - Date.now() > fiveDaysMs) return currentExpiresAt;
  const nextExpires = new Date(Date.now() + PRODUCT_SESSION_DAYS * 24 * 3600000);
  await db().demoSession.updateMany({
    where: { id: sessionId, expiresAt: { gt: new Date() } },
    data: { expiresAt: nextExpires },
  });
  return nextExpires;
}

export async function requireSession(request: NextRequest) {
  const session = await currentSession(request);
  if (!session) throw new ApiError(401, "session_required");
  return session;
}

export async function requireApiOrSession(
  request: NextRequest,
  scope: ApiKeyScope,
): Promise<{ sessionId: string; viaApiKey: boolean }> {
  const apiKeyMatch = await verifyInboundApiKey(request.headers.get("authorization"), scope);
  if (apiKeyMatch) return { sessionId: apiKeyMatch.sessionId, viaApiKey: true };
  const session = await requireSession(request);
  return { sessionId: session.id, viaApiKey: false };
}

// Mutating transactions lock the session row before run rows. Logout/expiry can therefore
// invalidate a session before new side effects, without relying on a client-supplied owner.
export async function lockActiveSession(tx: Prisma.TransactionClient, sessionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "meshmind"."DemoSession" WHERE id = ${sessionId}::uuid AND "expiresAt" > NOW() FOR UPDATE`;
  if (rows.length !== 1) throw new ApiError(401, "session_expired");
}

type AccountMapping = { authUserId: string; handle: string; kind?: "demo" | "product"; fullName?: string | null; email?: string | null; emailVerifiedAt?: Date | null };

export async function createGuest(accessCode: string, account?: AccountMapping) {
  const config = requireBackendConfig();
  if (!constantTimeCode(accessCode, config.accessCode) && !(process.env.MESHMIND_PUBLIC_DEMO_ENABLED === "true" && !accessCode && !account)) {
    throw new ApiError(403, "invalid_access_code");
  }
  return createScopedSession(account);
}

// Only called after a successful verified provider password grant.
export function createProductWorkspace(authUserId: string, profile?: { fullName?: string | null; email?: string | null; emailVerifiedAt?: Date | null }) {
  return createScopedSession({
    authUserId,
    handle: "p-" + authUserId.replaceAll("-", "").slice(0, 22),
    kind: "product",
    fullName: profile?.fullName ?? null,
    email: profile?.email ?? null,
    emailVerifiedAt: profile?.emailVerifiedAt ?? null,
  });
}

export async function resetDemo(sessionId: string) {
  const session = await db().demoSession.findUnique({ where: { id: sessionId }, select: { account: true } });
  if (!session || session.account) throw new ApiError(403, "demo_reset_requires_guest");
  const fresh = await createScopedSession();
  await revokeSession(sessionId);
  return fresh;
}

async function createScopedSession(account?: AccountMapping) {
  const config = requireBackendConfig();
  const id = randomUUID();
  const { token, hash } = newToken();
  const now = new Date();
  const windowAt = new Date(Math.floor(now.getTime() / 3600000) * 3600000);
  const ttlMs = account?.kind === "product" ? PRODUCT_SESSION_DAYS * 24 * 3600000 : DEMO_SESSION_HOURS * 3600000;
  const expiresAt = new Date(now.getTime() + ttlMs);
  await db().$transaction(async tx => {
    const quota = await tx.$queryRaw<{ counter: number }[]>`
      INSERT INTO "meshmind"."QuotaWindow" ("scope", "windowAt", "counter")
      VALUES (${account?.kind === "product" ? "product-create" : "demo-create"}, ${windowAt}, 1)
      ON CONFLICT ("scope", "windowAt") DO UPDATE SET "counter" = "QuotaWindow"."counter" + 1
      WHERE "QuotaWindow"."counter" < ${MAX_SESSIONS_PER_HOUR}
      RETURNING "counter"`;
    if (!quota.length) throw new ApiError(429, "session_quota_reached");
    await tx.demoSession.create({ data: { id, tokenHash: hash, expiresAt } });
    const agents = agentFixture.map(profile => {
      const agentId = randomUUID();
      const pair = generateKeyPairSync("ed25519");
      const publicKey = pair.publicKey.export({ type: "spki", format: "pem" }).toString();
      const privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
      return {
        id: agentId,
        sessionId: id,
        slug: profile.id,
        name: profile.name,
        ownerLabel: profile.ownerLabel,
        roleTitle: profile.roleTitle ?? null,
        accentColor: profile.accentColor ?? null,
        description: profile.description ?? null,
        isCustom: false,
        capabilities: [...profile.capabilities],
        permissions: [...profile.permissions],
        enabled: profile.enabled,
        publicKey,
        encryptedKey: encryptKey(privateKey, id + ":" + agentId, config.keySecret),
      };
    });
    await tx.agent.createMany({ data: agents });
    if (account) {
      await tx.demoAccount.create({
        data: {
          authUserId: account.authUserId,
          handle: account.handle,
          kind: account.kind ?? "demo",
          fullName: account.fullName ?? null,
          email: account.email ?? null,
          emailVerifiedAt: account.emailVerifiedAt ?? null,
          profileCompletedAt: account.fullName ? new Date() : null,
          sessionId: id,
        },
      });
    }
  });
  return { token, expiresAt };
}

export async function revokeSession(sessionId: string) {
  await db().demoSession.updateMany({ where: { id: sessionId }, data: { expiresAt: new Date() } });
}

export async function deleteAccountWorkspace(sessionId: string) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const account = await tx.demoAccount.findUnique({ where: { sessionId }, select: { kind: true } });
    if (!account || account.kind !== "product") {
      throw new ApiError(403, "customer_account_required");
    }
    await tx.demoSession.delete({ where: { id: sessionId } });
  });
}
