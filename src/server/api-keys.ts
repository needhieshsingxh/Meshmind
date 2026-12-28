import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import { ApiError } from "./config";

export const API_KEY_SCOPES = ["agents:read", "missions:read", "missions:run"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2).max(80),
  scopes: z.array(z.enum(API_KEY_SCOPES)).min(1).max(3).default(["agents:read", "missions:read"]),
}).strict();

function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export async function listApiKeys(sessionId: string) {
  const rows = await db().apiKey.findMany({
    where: { sessionId },
    orderBy: { createdAt: "desc" },
    take: 25,
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      scopes: true,
      lastUsedAt: true,
      revokedAt: true,
      createdAt: true,
    },
  });
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    keyPrefix: r.keyPrefix,
    scopes: r.scopes,
    lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    revokedAt: r.revokedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createApiKey(sessionId: string, input: z.infer<typeof createApiKeySchema>) {
  const activeCount = await db().apiKey.count({ where: { sessionId, revokedAt: null } });
  if (activeCount >= 10) throw new ApiError(429, "api_key_limit_reached");
  const plaintext = `mmk_${randomBytes(28).toString("base64url")}`;
  const keyPrefix = plaintext.slice(0, 12);
  const keyHash = hashApiKey(plaintext);
  const row = await db().apiKey.create({
    data: {
      sessionId,
      name: input.name,
      keyPrefix,
      keyHash,
      scopes: [...new Set(input.scopes)],
    },
    select: { id: true, name: true, keyPrefix: true, scopes: true, createdAt: true },
  });
  return {
    apiKey: {
      id: row.id,
      name: row.name,
      keyPrefix: row.keyPrefix,
      scopes: row.scopes,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: row.createdAt.toISOString(),
    },
    // Returned ONCE on creation; never stored or readable again.
    secret: plaintext,
  };
}

export async function revokeApiKey(sessionId: string, id: string) {
  const row = await db().apiKey.findFirst({ where: { id, sessionId } });
  if (!row) throw new ApiError(404, "api_key_not_found");
  await db().apiKey.update({
    where: { id },
    data: { revokedAt: row.revokedAt ?? new Date() },
  });
}

export async function verifyInboundApiKey(authHeader: string | null, requiredScope: ApiKeyScope): Promise<{ sessionId: string; keyId: string } | null> {
  if (!authHeader?.startsWith("Bearer mmk_")) return null;
  const token = authHeader.slice(7).trim();
  if (token.length < 30 || token.length > 128) throw new ApiError(401, "invalid_api_key");
  const keyHash = hashApiKey(token);
  const record = await db().apiKey.findUnique({
    where: { keyHash },
    select: { id: true, sessionId: true, scopes: true, revokedAt: true, session: { select: { expiresAt: true } } },
  });
  if (!record || record.revokedAt || record.session.expiresAt <= new Date()) {
    throw new ApiError(401, "invalid_api_key");
  }
  if (!record.scopes.includes(requiredScope)) {
    throw new ApiError(403, "insufficient_api_key_scope");
  }
  await db().apiKey.update({ where: { id: record.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  return { sessionId: record.sessionId, keyId: record.id };
}
