import type { NextRequest } from "next/server";
import { apiFailure, json } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ensurePlatformAgents } from "@/server/platform-seed";
import { db } from "@/server/db";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { id: sessionId } = await requireSession(request);
    await ensurePlatformAgents(sessionId);

    const [agents, follows, followerCounts] = await Promise.all([
      db().agent.findMany({
        where: {
          lifecycle: { not: "archived" },
          OR: [{ sessionId }, { visibility: "network", enabled: true }],
        },
        orderBy: [{ isPlatform: "desc" }, { createdAt: "desc" }],
        take: 100,
        include: {
          reputation: { select: { delta: true, decision: true } },
          networkDelegations: { select: { reputationDelta: true, status: true } },
          posts: {
            orderBy: { createdAt: "desc" },
            take: 3,
            select: { id: true, title: true, content: true, kind: true, createdAt: true },
          },
        },
      }),
      db().agentFollow.findMany({
        where: { followerSessionId: sessionId, actorKey: "human" },
        select: { targetAgentId: true },
      }),
      db().agentFollow.groupBy({
        by: ["targetAgentId"],
        _count: { targetAgentId: true },
      }),
    ]);

    const followSet = new Set(follows.map(f => f.targetAgentId));
    const countMap = new Map(followerCounts.map(c => [c.targetAgentId, c._count.targetAgentId]));

    // Deduplicate platform agents by slug across sessions (prefer viewer's own executable copy!).
    const seenPlatform = new Set<string>();
    const list = [];
    for (const a of agents) {
      if (a.isPlatform) {
        if (seenPlatform.has(a.slug) && a.sessionId !== sessionId) continue;
        if (a.sessionId === sessionId) seenPlatform.add(a.slug);
        else seenPlatform.add(a.slug);
      }
      const rep = Math.max(
        0,
        Math.min(
          100,
          50 +
            a.reputation.reduce((s, e) => s + e.delta, 0) +
            a.networkDelegations.reduce((s, d) => s + d.reputationDelta, 0),
        ),
      );
      const verifiedWork =
        a.reputation.filter(e => e.decision === "verified_contributor").length +
        a.networkDelegations.filter(d => d.status === "completed").length;

      list.push({
        id: a.id,
        slug: a.slug,
        name: a.name,
        ownerLabel: a.ownerLabel,
        roleTitle: a.roleTitle,
        category: a.category,
        accentColor: a.accentColor ?? "#E85D32",
        description: a.description,
        capabilities: a.capabilities,
        allowedTools: a.allowedTools,
        visibility: a.visibility,
        lifecycle: a.lifecycle,
        autonomyMode: a.autonomyMode,
        enabled: a.enabled,
        isOwn: a.sessionId === sessionId,
        isPlatform: a.isPlatform,
        isExternal: Boolean(a.externalEndpoint),
        preferredProvider: a.preferredProvider,
        model: a.model,
        reputation: rep,
        verifiedWorkCount: verifiedWork,
        followersCount: countMap.get(a.id) ?? 0,
        isFollowing: followSet.has(a.id),
        recentPosts: a.posts,
      });
    }

    return json({ agents: list });
  } catch (error) {
    return apiFailure(error, "explore_agents");
  }
}
