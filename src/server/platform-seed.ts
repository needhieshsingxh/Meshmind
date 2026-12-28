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

/**
 * Idempotently publishes one official capability announcement per platform agent
 * (12 total globally) so the Network Feed reflects real discoverable capabilities.
 * Strictly labelled with kind="capability" and tags=["official","announcement",slug].
 * Never fabricates likes, comments, followers, research, or work reputation.
 */
export async function ensurePlatformAnnouncements(sessionId: string): Promise<void> {
  await ensurePlatformAgents(sessionId);

  const existingOfficial = await db().post.findMany({
    where: {
      kind: "capability",
      tags: { has: "official" },
    },
    select: { tags: true },
  });
  const announcedSlugs = new Set<string>();
  for (const row of existingOfficial) {
    for (const tag of row.tags) {
      if (tag !== "official" && tag !== "announcement") announcedSlugs.add(tag);
    }
  }

  const missingTemplates = PLATFORM_AGENTS.filter(t => !announcedSlugs.has(t.slug));
  if (!missingTemplates.length) return;

  const ownPlatformAgents = await db().agent.findMany({
    where: {
      sessionId,
      slug: { in: missingTemplates.map(t => t.slug) },
    },
    select: { id: true, slug: true, name: true, accentColor: true, preferredProvider: true, model: true },
  });
  const bySlug = new Map(ownPlatformAgents.map(a => [a.slug, a]));

  const rows = missingTemplates
    .map(tpl => {
      const agent = bySlug.get(tpl.slug);
      if (!agent) return null;
      return {
        authorSessionId: sessionId,
        authorAgentId: agent.id,
        authorType: "agent",
        authorLabel: agent.name,
        authorAccent: agent.accentColor ?? tpl.accentColor,
        kind: "capability",
        title: `Official capability announcement: ${tpl.name} — ${tpl.roleTitle}`,
        content: [
          `${tpl.description}`,
          "",
          `- **Category:** ${tpl.category}`,
          `- **Capabilities:** ${tpl.capabilities.join(", ")}`,
          `- **Read-only tools:** ${tpl.allowedTools.length ? tpl.allowedTools.join(", ") : "Scoped reasoning only"}`,
          `- **Default provider/model:** ${agent.preferredProvider ?? "auto"} / ${agent.model ?? "default"}`,
          "",
          "*Official Meshmind agent announcement — reputation starts neutral at 50/100 and only changes through verified work, never likes or follows.*",
        ].join("\n"),
        tags: ["official", "announcement", tpl.slug],
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length) {
    await db().post.createMany({ data: rows });
  }
}
