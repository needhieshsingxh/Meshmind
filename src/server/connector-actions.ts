import "server-only";
import { db } from "./db";
import { requireBackendConfig } from "./config";
import { decryptKey } from "@/domain/session-security";
import { createPinnedFetch } from "./mcp-client";
import { pinnedAddress } from "./customer-connectors";
import { publicEndpoint } from "@/domain/customer-connectors";

function markdownToNotionBlocks(markdown: string) {
  const lines = markdown.split(/\r?\n/);
  const blocks: Array<Record<string, unknown>> = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (blocks.length >= 90) break;
    if (line.startsWith("### ")) {
      blocks.push({ object: "block", type: "heading_3", heading_3: { rich_text: [{ type: "text", text: { content: line.slice(4).slice(0, 1900) } }] } });
    } else if (line.startsWith("## ")) {
      blocks.push({ object: "block", type: "heading_2", heading_2: { rich_text: [{ type: "text", text: { content: line.slice(3).slice(0, 1900) } }] } });
    } else if (line.startsWith("# ")) {
      blocks.push({ object: "block", type: "heading_1", heading_1: { rich_text: [{ type: "text", text: { content: line.slice(2).slice(0, 1900) } }] } });
    } else if (/^[-*]\s+/.test(line)) {
      blocks.push({ object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: [{ type: "text", text: { content: line.replace(/^[-*]\s+/, "").slice(0, 1900) } }] } });
    } else {
      blocks.push({ object: "block", type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: line.slice(0, 1900) } }] } });
    }
  }
  return blocks;
}

/**
 * Real authorized Notion page creation — invoked ONLY after explicit human inline approval!
 * Never fabricates page URLs or succeeds without HTTP 200 from api.notion.com.
 */
export async function createAuthorizedNotionPage(params: {
  sessionId: string;
  title: string;
  markdownContent: string;
  parentPageId?: string;
}): Promise<{ ok: true; pageId: string; url: string } | { ok: false; error: string; message: string }> {
  const conn = await db().connection.findFirst({
    where: { sessionId: params.sessionId, provider: "notion", enabled: true },
  });
  if (!conn || !conn.encryptedToken) {
    return { ok: false, error: "notion_not_connected", message: "Connect Notion under Connections before saving pages." };
  }
  try {
    const keySecret = requireBackendConfig().keySecret;
    const token = decryptKey(conn.encryptedToken, `conn:${params.sessionId}:${conn.id}`, keySecret);
    const base = publicEndpoint("https://api.notion.com")!;
    const ip = await pinnedAddress(base);
    const safeFetch = createPinnedFetch(ip, base.origin, token, { allowSafeQuery: true });
    const headers = {
      "Content-Type": "application/json",
      "Notion-Version": "2022-06-28",
    };

    let parentId = params.parentPageId;
    if (!parentId && Array.isArray(conn.selectedResources)) {
      const first = conn.selectedResources.find((x): x is string => typeof x === "string" && /^[A-Za-z0-9-]{8,64}$/.test(x));
      if (first) parentId = first;
    }
    if (!parentId) {
      const searchRes = await safeFetch("https://api.notion.com/v1/search", {
        method: "POST",
        headers,
        body: JSON.stringify({ page_size: 5, filter: { value: "page", property: "object" } }),
      });
      if (!searchRes.ok) {
        return { ok: false, error: "notion_search_failed", message: `Notion search returned HTTP ${searchRes.status}. Ensure pages are shared with your Meshmind integration.` };
      }
      const searchJson = (await searchRes.json()) as { results?: Array<{ id?: string; object?: string }> };
      parentId = searchJson.results?.find(r => r.object === "page" && r.id)?.id;
    }
    if (!parentId) {
      return { ok: false, error: "notion_no_parent_page", message: "No accessible Notion parent page found. Share at least one page with your Meshmind Notion connection." };
    }

    const blocks = markdownToNotionBlocks(params.markdownContent);
    const createRes = await safeFetch("https://api.notion.com/v1/pages", {
      method: "POST",
      headers,
      body: JSON.stringify({
        parent: { type: "page_id", page_id: parentId },
        properties: {
          title: { title: [{ type: "text", text: { content: params.title.slice(0, 120) } }] },
        },
        children: blocks,
      }),
    });

    if (!createRes.ok) {
      const errBody = await createRes.text().catch(() => "");
      return {
        ok: false,
        error: `notion_write_http_${createRes.status}`,
        message: `Notion returned HTTP ${createRes.status}${errBody.includes("permission") ? " — enable 'Insert content' capability in your Notion integration settings." : "."}`,
      };
    }

    const created = (await createRes.json()) as { id?: string; url?: string };
    await db().connectionActivity.create({
      data: {
        sessionId: params.sessionId,
        connectionId: conn.id,
        kind: "notion",
        action: "create_page",
        target: params.title.slice(0, 120),
        outcome: "success",
        detail: created.url?.slice(0, 200) ?? created.id ?? "created",
      },
    });
    return {
      ok: true,
      pageId: String(created.id ?? ""),
      url: String(created.url ?? ""),
    };
  } catch {
    return { ok: false, error: "notion_unreachable", message: "Could not reach api.notion.com." };
  }
}

/**
 * Rich read-only GitHub inspection for authorized repositories (files, commits, PRs, issues).
 */
export async function inspectAuthorizedGitHubRepo(sessionId: string, repo: string) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return { ok: false as const, error: "invalid_repo_name" };
  }
  const conn = await db().connection.findFirst({
    where: { sessionId, provider: "github", enabled: true },
  });
  if (!conn?.encryptedToken) return { ok: false as const, error: "github_not_connected" };
  const token = decryptKey(conn.encryptedToken, `conn:${sessionId}:${conn.id}`, requireBackendConfig().keySecret);
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "Meshmind/2.0", "X-GitHub-Api-Version": "2022-11-28" };
  const base = publicEndpoint("https://api.github.com")!;
  const ip = await pinnedAddress(base);
  const safeFetch = createPinnedFetch(ip, base.origin, token, { allowSafeQuery: true });
  const [metaRes, commitsRes, prsRes, issuesRes] = await Promise.all([
    safeFetch(`https://api.github.com/repos/${repo}`, { headers }),
    safeFetch(`https://api.github.com/repos/${repo}/commits?per_page=8`, { headers }),
    safeFetch(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=8`, { headers }),
    safeFetch(`https://api.github.com/repos/${repo}/issues?state=open&per_page=8`, { headers }),
  ]);
  if (!metaRes.ok) return { ok: false as const, error: `github_http_${metaRes.status}` };
  return {
    ok: true as const,
    meta: await metaRes.json(),
    commits: commitsRes.ok ? await commitsRes.json() : [],
    pulls: prsRes.ok ? await prsRes.json() : [],
    issues: issuesRes.ok ? await issuesRes.json() : [],
  };
}
