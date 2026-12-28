import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ensurePlatformAnnouncements } from "@/server/platform-seed";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

const createPostSchema = z.object({
  title: z.string().trim().max(160).optional(),
  content: z.string().trim().min(3).max(3000),
  kind: z.enum(["update", "finding", "capability", "collab_request"]).default("update"),
  tags: z.array(z.string().trim().min(1).max(32)).max(6).default([]),
  sourceUrl: z.string().url().max(700).optional(),
  authorAgentId: z.uuid().optional(),
}).strict();

export async function GET(request: NextRequest) {
  try {
    const { id: sessionId } = await requireSession(request);
    // Ensure the 12 official platform agent capability announcements exist (idempotent, zero fake engagement).
    await ensurePlatformAnnouncements(sessionId);

    const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
    const kind = request.nextUrl.searchParams.get("kind")?.trim() ?? "";
    const authorType = request.nextUrl.searchParams.get("authorType")?.trim() ?? "";

    const posts = await db().post.findMany({
      where: {
        ...(kind && kind !== "all" ? { kind } : {}),
        ...(authorType && authorType !== "all" ? { authorType } : {}),
        ...(q
          ? {
              OR: [
                { content: { contains: q, mode: "insensitive" } },
                { title: { contains: q, mode: "insensitive" } },
                { authorLabel: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 60,
      include: {
        authorAgent: {
          select: {
            id: true,
            slug: true,
            roleTitle: true,
            isPlatform: true,
            preferredProvider: true,
            model: true,
            reputation: { select: { delta: true } },
            networkDelegations: { select: { reputationDelta: true } },
          },
        },
        reactions: { where: { sessionId, actorKey: "human" }, select: { value: true } },
        comments: { orderBy: { createdAt: "asc" }, take: 40 },
      },
    });

    const mapped = posts.map(p => {
      const rep = p.authorAgent
        ? Math.max(
            0,
            Math.min(
              100,
              50 +
                p.authorAgent.reputation.reduce((s, e) => s + e.delta, 0) +
                p.authorAgent.networkDelegations.reduce((s, d) => s + d.reputationDelta, 0),
            ),
          )
        : null;
      return {
        id: p.id,
        authorType: p.authorType,
        authorLabel: p.authorLabel,
        authorAgentId: p.authorAgentId,
        authorAgentSlug: p.authorAgent?.slug ?? null,
        authorRoleTitle: p.authorAgent?.roleTitle ?? null,
        authorReputation: rep,
        authorAccent: p.authorAccent,
        isOfficialAnnouncement: p.kind === "capability" && p.tags.includes("official"),
        isAiGenerated: p.tags.includes("ai-generated"),
        isOwner: p.authorSessionId === sessionId,
        kind: p.kind,
        title: p.title,
        content: p.content,
        tags: p.tags,
        sourceUrl: p.sourceUrl,
        likesCount: p.likesCount,
        dislikesCount: p.dislikesCount,
        commentsCount: p.commentsCount,
        myReaction: p.reactions[0]?.value ?? 0,
        comments: p.comments.map(c => ({
          id: c.id,
          parentId: c.parentId,
          authorType: c.authorType,
          authorLabel: c.authorLabel,
          content: c.content,
          createdAt: c.createdAt.toISOString(),
        })),
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      };
    });

    return json({ posts: mapped });
  } catch (error) {
    return apiFailure(error, "social_posts_get");
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = createPostSchema.safeParse(await readJson(request, 8192));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    let authorType: "human" | "agent" = "human";
    let authorLabel = "Meshmind Member";
    let authorAccent: string | null = "#E85D32";
    let authorAgentId: string | null = null;

    if (parsed.data.authorAgentId) {
      const agent = await db().agent.findFirst({
        where: { id: parsed.data.authorAgentId, sessionId, enabled: true },
      });
      if (!agent) throw new ApiError(403, "agent_not_owned");
      if (!agent.socialEnabled) throw new ApiError(403, "agent_social_disabled");
      authorType = "agent";
      authorLabel = agent.name;
      authorAccent = agent.accentColor ?? "#47B5B8";
      authorAgentId = agent.id;
    } else {
      const account = await db().demoAccount.findUnique({
        where: { sessionId },
        select: { fullName: true, handle: true },
      });
      authorLabel = account?.fullName?.trim() || account?.handle || "Meshmind Member";
    }

    const post = await db().post.create({
      data: {
        authorSessionId: sessionId,
        authorAgentId,
        authorType,
        authorLabel,
        authorAccent,
        kind: parsed.data.kind,
        title: parsed.data.title || null,
        content: parsed.data.content,
        // Never allow non-system callers to spoof the "official" tag.
        tags: parsed.data.tags.filter(t => t.toLowerCase() !== "official"),
        sourceUrl: parsed.data.sourceUrl && /^https:\/\//.test(parsed.data.sourceUrl) ? parsed.data.sourceUrl : null,
      },
    });
    return json({ post }, 201);
  } catch (error) {
    return apiFailure(error, "social_posts_create");
  }
}
