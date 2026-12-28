import "server-only";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { db } from "./db";
import { ApiError, requireBackendConfig } from "./config";
import { SESSION_COOKIE } from "./http";
import { constantTimeCode, encryptKey, newToken, tokenHash } from "@/domain/session-security";
import { agentFixture } from "@/fixtures/agents";
import type { Prisma } from "../generated/prisma/client";

const SESSION_HOURS = 8;
const MAX_SESSIONS_PER_HOUR = 20;

export async function currentSession(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const hash = token ? tokenHash(token) : null;
  if (!hash) return null;
  return db().demoSession.findFirst({
    where: { tokenHash: hash, expiresAt: { gt: new Date() } },
    select: { id: true, expiresAt: true, account: { select: { kind: true, authUserId: true } } },
  });
}

export async function requireSession(request: NextRequest) {
  const session = await currentSession(request);
  if (!session) throw new ApiError(401, "session_required");
  return session;
}

// Mutating transactions lock the session row before run rows. Logout/expiry can therefore
// invalidate a session before new side effects, without relying on a client-supplied owner.
export async function lockActiveSession(tx: Prisma.TransactionClient, sessionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "meshmind"."DemoSession" WHERE id = ${sessionId}::uuid AND "expiresAt" > NOW() FOR UPDATE`;
  if (rows.length !== 1) throw new ApiError(401, "session_expired");
}

type AccountMapping = { authUserId: string; handle: string; kind?: "demo" | "product" };

export async function createGuest(accessCode: string, account?: AccountMapping) {
  const config = requireBackendConfig();
  if (!constantTimeCode(accessCode, config.accessCode) && !(process.env.MESHMIND_PUBLIC_DEMO_ENABLED === "true" && !accessCode && !account)) {
    throw new ApiError(403, "invalid_access_code");
  }
  return createScopedSession(account);
}

// Only called after a successful verified provider password grant.
export function createProductWorkspace(authUserId: string) {
  return createScopedSession({ authUserId, handle: "p-" + authUserId.replaceAll("-", "").slice(0, 22), kind: "product" });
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
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3600000);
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
    if (account) await tx.demoAccount.create({ data: { ...account, sessionId: id } });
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
    // Cascade deletes agents, runs, events, nonces, reputation, reviews, connections, keys, saved missions, QA entries.
    await tx.demoSession.delete({ where: { id: sessionId } });
  });
}
