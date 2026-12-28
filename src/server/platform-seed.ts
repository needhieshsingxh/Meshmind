import "server-only";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { db } from "./db";
import { requireBackendConfig } from "./config";
import { encryptKey } from "@/domain/session-security";
import { PLATFORM_AGENTS } from "@/domain/platform-agents";

/**
 * Idempotently provisions all 12 executable platform-owned specialist agents
 * inside the given workspace session. Existing agents (including reputation,
 * keys, and user edits) are never overwritten or deleted.
 */
export async function ensurePlatformAgents(sessionId: string): Promise<void> {
  const existing = await db().agent.findMany({
    where: { sessionId },
    select: { slug: true },
  });
  const have = new Set(existing.map(a => a.slug));
  const missing = PLATFORM_AGENTS.filter(t => !have.has(t.slug));
  if (!missing.length) return;

  const keySecret = requireBackendConfig().keySecret;
  await db().agent.createMany({
    data: missing.map(tpl => {
      const id = randomUUID();
      const pair = generateKeyPairSync("ed25519");
      return {
        id,
        sessionId,
        slug: tpl.slug,
        name: tpl.name,
        ownerLabel: tpl.ownerLabel,
        roleTitle: tpl.roleTitle,
        accentColor: tpl.accentColor,
        description: tpl.description,
        instructions: tpl.instructions,
        category: tpl.category,
        isCustom: false,
        isPlatform: true,
        lifecycle: "published",
        autonomyMode: "supervised",
        visibility: "network",
        preferredProvider: tpl.preferredProvider,
        model: tpl.model,
        fallbackModels: ["openai/gpt-oss-20b", "gpt-oss-120b", "gemini-3.5-flash-lite"],
        allowedTools: tpl.allowedTools,
        memoryEnabled: true,
        capabilities: tpl.capabilities,
        permissions: tpl.permissions,
        enabled: true,
        publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
        encryptedKey: encryptKey(pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), `${sessionId}:${id}`, keySecret),
      };
    }),
    skipDuplicates: true,
  });
}
