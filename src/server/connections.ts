import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "../generated/prisma/client";
import { db } from "./db";
import { ApiError, requireBackendConfig } from "./config";
import { encryptKey, decryptKey } from "@/domain/session-security";
import { publicEndpoint } from "@/domain/customer-connectors";
import { pinnedAddress } from "./customer-connectors";
import { createPinnedFetch, inspectMcpServer, callMcpReadTool, readMcpResource } from "./mcp-client";
import { reserveConnection } from "./integrations";
import { sanitizeText } from "@/domain/document-parser";
import {
  CONNECTOR_CATALOG,
  connectorProviderSchema,
  type ConnectorProviderId,
  type ConnectorStatus,
} from "@/domain/connector-catalog";

const FORBIDDEN_HEADER_NAMES = new Set(["host", "content-length", "transfer-encoding", "connection", "upgrade", "cookie", "set-cookie", "proxy-authorization", "origin", "referer"]);
const FORBIDDEN_QUERY_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const customHeadersSchema = z.record(
  z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9-]+$/),
  z.string().max(1024).regex(/^[\x20-\x7e]*$/),
).refine(
  obj => Object.keys(obj).length <= 10 && Object.keys(obj).every(k => !FORBIDDEN_HEADER_NAMES.has(k.toLowerCase())),
  "Up to 10 safe custom HTTP headers are allowed.",
);

export const queryParamsSchema = z.record(
  z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/),
  z.string().max(256).regex(/^[\x20-\x7e]*$/),
).refine(
  obj => Object.keys(obj).length <= 10 && Object.keys(obj).every(k => !FORBIDDEN_QUERY_KEYS.has(k)),
  "Up to 10 safe query parameters are allowed.",
);

export const selectedResourcesSchema = z.array(
  z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_./:-]+$/),
).max(10);

export const authTypeSchema = z.enum(["none", "bearer", "api_key", "basic", "custom_headers"]);

export const createConnectionSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(240).default(""),
  kind: z.enum(["api", "mcp"]),
  provider: connectorProviderSchema.default("custom_rest"),
  url: z.string().trim().max(700),
  authType: authTypeSchema.default("bearer"),
  authHeaderName: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9-]+$/).optional(),
  token: z.string().regex(/^[\x21-\x7e]{1,1024}$/).optional(),
  customHeaders: customHeadersSchema.optional(),
  queryParams: queryParamsSchema.optional(),
  selectedResources: selectedResourcesSchema.optional(),
  permissions: z.array(z.enum(["read", "list_tools", "read_resources", "call_readonly_tools"])).min(1).max(4).default(["read"]),
  authorizedForMissions: z.boolean().default(false),
  consent: z.literal(true),
}).strict();

export const updateConnectionSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(240).optional(),
  url: z.string().trim().max(700).optional(),
  authType: authTypeSchema.optional(),
  authHeaderName: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9-]+$/).nullable().optional(),
  enabled: z.boolean().optional(),
  authorizedForMissions: z.boolean().optional(),
  permissions: z.array(z.enum(["read", "list_tools", "read_resources", "call_readonly_tools"])).min(1).max(4).optional(),
  allowedTools: z.array(z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/)).max(30).optional(),
  queryParams: queryParamsSchema.nullable().optional(),
  selectedResources: selectedResourcesSchema.nullable().optional(),
  token: z.string().regex(/^[\x21-\x7e]{1,1024}$/).nullable().optional(),
  customHeaders: customHeadersSchema.nullable().optional(),
  disconnect: z.boolean().optional(),
}).strict();

function safeConnectionDto(row: {
  id: string;
  name: string;
  description: string;
  kind: string;
  provider: string;
  url: string;
  authType: string;
  authHeaderName: string | null;
  hasToken: boolean;
  hasHeaders: boolean;
  queryParams: unknown;
  selectedResources: unknown;
  permissions: string[];
  enabled: boolean;
  authorizedForMissions: boolean;
  status: string;
  lastTestedAt: Date | null;
  lastStatus: string | null;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    kind: row.kind as "api" | "mcp",
    provider: (row.provider || (row.kind === "mcp" ? "custom_mcp" : "custom_rest")) as ConnectorProviderId,
    url: row.url,
    authType: row.authType as z.infer<typeof authTypeSchema>,
    authHeaderName: row.authHeaderName,
    hasToken: row.hasToken,
    hasHeaders: row.hasHeaders,
    queryParams: (row.queryParams && typeof row.queryParams === "object" && !Array.isArray(row.queryParams))
      ? (row.queryParams as Record<string, string>)
      : null,
    selectedResources: Array.isArray(row.selectedResources)
      ? row.selectedResources.filter((x): x is string => typeof x === "string")
      : [],
    permissions: row.permissions,
    enabled: row.enabled,
    authorizedForMissions: row.authorizedForMissions,
    status: (row.status || "disconnected") as ConnectorStatus,
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastStatus: row.lastStatus,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type ConnectionDto = ReturnType<typeof safeConnectionDto>;

function isValidOAuthCallbackUri(uri: string | undefined, expectedPath: string): boolean {
  if (!uri?.trim()) return false;
  try {
    const parsed = new URL(uri.trim());
    const localHttp = parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname);
    return (parsed.protocol === "https:" || localHttp) && parsed.pathname === expectedPath && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}

export function notionOAuthStatus(env: Record<string, string | undefined> = process.env) {
  const clientId = env.NOTION_OAUTH_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.NOTION_OAUTH_CLIENT_SECRET?.trim() ?? "";
  const redirectUri = env.NOTION_OAUTH_REDIRECT_URI?.trim() ?? "";
  const credentialsPresent = !!(clientId && clientSecret && redirectUri);
  const redirectValid = isValidOAuthCallbackUri(redirectUri, "/api/integrations/notion/callback");
  const configured = credentialsPresent && redirectValid;

  return {
    provider: "notion",
    configured,
    available: true,
    oauthConfigured: configured,
    credentialsPresent,
    redirectValid,
    routesImplemented: true,
    scopes: ["read_content"],
    setupNote: configured
      ? "Notion OAuth ready — click Connect Notion to authorize read-only workspace access, or use a manual internal integration token below."
      : credentialsPresent && !redirectValid
        ? "NOTION_OAUTH_REDIRECT_URI must be an HTTPS URL (or localhost HTTP) ending with /api/integrations/notion/callback. Manual token fallback remains available."
        : "Connect immediately with a Notion Internal Integration Secret (Read content only), or set NOTION_OAUTH_CLIENT_ID, NOTION_OAUTH_CLIENT_SECRET, and NOTION_OAUTH_REDIRECT_URI for one-click OAuth.",
  };
}

export function googleDriveOAuthStatus(env: Record<string, string | undefined> = process.env) {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ?? "";
  const redirectUri = env.GOOGLE_OAUTH_REDIRECT_URI?.trim() ?? "";
  const credentialsPresent = !!(clientId && clientSecret && redirectUri);
  const redirectValid = isValidOAuthCallbackUri(redirectUri, "/api/integrations/google/callback");
  const configured = credentialsPresent && redirectValid;

  return {
    provider: "google_drive",
    configured,
    available: configured,
    credentialsPresent,
    redirectValid,
    routesImplemented: true,
    scopes: ["https://www.googleapis.com/auth/drive.readonly"],
    setupNote: configured
      ? "Configured and ready — click Connect to authorize read-only Google Drive access (not connected until you complete Google sign-in)."
      : credentialsPresent && !redirectValid
        ? "GOOGLE_OAUTH_REDIRECT_URI must be an HTTPS URL (or localhost HTTP) ending with /api/integrations/google/callback."
        : "Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI in server environment to enable PKCE read-only Drive OAuth.",
  };
}

export function connectorOAuthStatus(env: Record<string, string | undefined> = process.env) {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ?? "";
  const redirectUri = env.GOOGLE_OAUTH_REDIRECT_URI?.trim() ?? "";
  const googlePresent = !!(clientId && clientSecret && redirectUri);
  const redirectValid = isValidOAuthCallbackUri(redirectUri, "/api/integrations/google/callback");
  const googleConfigured = googlePresent && redirectValid;
  const githubPresent = !!(env.GITHUB_OAUTH_CLIENT_ID?.trim() && env.GITHUB_OAUTH_CLIENT_SECRET?.trim());
  return [
    googleDriveOAuthStatus(env),
    {
      provider: "gmail",
      configured: googleConfigured,
      available: googleConfigured,
      credentialsPresent: googlePresent,
      redirectValid,
      routesImplemented: true,
      scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
      setupNote: googleConfigured
        ? "Configured and ready — click Connect to authorize read-only Gmail access (never sends or deletes email)."
        : googlePresent && !redirectValid
          ? "GOOGLE_OAUTH_REDIRECT_URI must be an HTTPS URL (or localhost HTTP) ending with /api/integrations/google/callback."
          : "Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI in server environment for read-only Gmail OAuth.",
    },
    {
      provider: "github",
      configured: true,
      available: true,
      credentialsPresent: true,
      oauthConfigured: !!(env.GITHUB_OAUTH_CLIENT_ID?.trim() && env.GITHUB_OAUTH_CLIENT_SECRET?.trim() && env.GITHUB_OAUTH_REDIRECT_URI?.trim()),
      routesImplemented: githubPresent,
      scopes: ["read:user", "repo"],
      setupNote: githubPresent
        ? "GitHub OAuth is configured and ready — click Connect GitHub, or use a fine-grained read-only PAT."
        : "Connect immediately with a fine-grained read-only GitHub Personal Access Token (Metadata/Contents/Issues read).",
    },
    notionOAuthStatus(env),
    {
      provider: "slack",
      configured: true,
      available: true,
      credentialsPresent: true,
      routesImplemented: false,
      scopes: ["channels:read", "channels:history"],
      setupNote: "Connect immediately with a read-only Slack Bot Token (channels:read, channels:history only — no chat:write).",
    },
  ];
}

export function getConnectorCatalog() {
  return CONNECTOR_CATALOG;
}

function decryptConnToken(sessionId: string, connId: string, encrypted: string | null): string | undefined {
  if (!encrypted) return undefined;
  return decryptKey(encrypted, `conn:${sessionId}:${connId}`, requireBackendConfig().keySecret);
}

function decryptConnHeaders(sessionId: string, connId: string, encrypted: string | null): Record<string, string> {
  if (!encrypted) return {};
  try {
    const raw = decryptKey(encrypted, `conn-hdr:${sessionId}:${connId}`, requireBackendConfig().keySecret);
    return customHeadersSchema.parse(JSON.parse(raw));
  } catch {
    return {};
  }
}

function buildRestAuthHeaders(
  sessionId: string,
  conn: { id: string; authType: string; authHeaderName: string | null; encryptedToken: string | null; encryptedHeaders: string | null },
): { bearerToken?: string; extraHeaders: Record<string, string> } {
  const token = decryptConnToken(sessionId, conn.id, conn.encryptedToken);
  const extraHeaders = decryptConnHeaders(sessionId, conn.id, conn.encryptedHeaders);
  if (conn.authType === "bearer" && token) return { bearerToken: token, extraHeaders };
  if (conn.authType === "api_key" && token) {
    const headerName = conn.authHeaderName && !FORBIDDEN_HEADER_NAMES.has(conn.authHeaderName.toLowerCase())
      ? conn.authHeaderName
      : "X-API-Key";
    return { extraHeaders: { ...extraHeaders, [headerName]: token } };
  }
  if (conn.authType === "basic" && token) {
    return { extraHeaders: { ...extraHeaders, Authorization: `Basic ${Buffer.from(token).toString("base64")}` } };
  }
  return { extraHeaders };
}

function appendSafeQueryParams(url: URL, rawParams: unknown): string {
  if (!rawParams || typeof rawParams !== "object" || Array.isArray(rawParams)) return url.href;
  const copy = new URL(url.href);
  for (const [k, v] of Object.entries(rawParams as Record<string, unknown>)) {
    if (!FORBIDDEN_QUERY_KEYS.has(k) && typeof v === "string" && k.length <= 64 && v.length <= 256) {
      copy.searchParams.set(k, v);
    }
  }
  return copy.href;
}

function extractNotionPlainText(blocksJson: unknown): string {
  const results = (blocksJson as { results?: Array<Record<string, unknown>> })?.results;
  if (!Array.isArray(results)) return "";
  const lines: string[] = [];
  for (const block of results) {
    const type = typeof block.type === "string" ? block.type : "";
    const content = block[type] as { rich_text?: Array<{ plain_text?: string }>; checked?: boolean } | undefined;
    const text = Array.isArray(content?.rich_text)
      ? content.rich_text.map(r => r.plain_text ?? "").join("")
      : "";
    if (text.trim()) {
      const prefix = type === "to_do" ? (content?.checked ? "[x] " : "[ ] ")
        : type === "bulleted_list_item" || type === "numbered_list_item" ? "- "
        : type.startsWith("heading_") ? "## "
        : "";
      lines.push(prefix + text.trim());
    }
  }
  return lines.join("\n");
}

const QUERY_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "about", "your", "have", "what", "which",
  "analyze", "analyse", "summarize", "summary", "read", "find", "fetch", "get", "show", "check", "review",
  "compare", "extract", "research", "connected", "authorized", "please", "help", "tell", "list", "page",
  "pages", "notion", "google", "drive", "gmail", "email", "emails", "github", "repo", "repos", "slack",
  "channel", "messages", "file", "files", "doc", "docs", "document", "using", "based", "data",
]);

export function extractObjectiveKeywords(objective?: string): string {
  if (!objective) return "";
  const tokens = objective
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter(w => w.length >= 3 && !QUERY_STOPWORDS.has(w));
  return [...new Set(tokens)].slice(0, 3).join(" ");
}

async function refreshGoogleTokenIfExpired(
  sessionId: string,
  conn: { id: string; provider: string; encryptedToken: string | null; encryptedRefreshToken: string | null; tokenExpiresAt: Date | null },
): Promise<string | undefined> {
  if (!conn.encryptedToken) return undefined;
  const current = decryptConnToken(sessionId, conn.id, conn.encryptedToken);
  if (!["google_drive", "gmail"].includes(conn.provider)) return current;
  if (!conn.tokenExpiresAt || conn.tokenExpiresAt.getTime() > Date.now() + 60_000) return current;
  if (!conn.encryptedRefreshToken) return current;
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return current;
  try {
    const keySecret = requireBackendConfig().keySecret;
    const refreshToken = decryptKey(conn.encryptedRefreshToken, `conn-ref:${sessionId}:${conn.id}`, keySecret);
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return current;
    const parsed = z.object({ access_token: z.string().min(10), expires_in: z.number().optional() }).safeParse(await res.json());
    if (!parsed.success) return current;
    const nextExpiry = parsed.data.expires_in ? new Date(Date.now() + Math.max(60, parsed.data.expires_in) * 1000) : null;
    await db().connection.update({
      where: { id: conn.id },
      data: {
        encryptedToken: encryptKey(parsed.data.access_token, `conn:${sessionId}:${conn.id}`, keySecret),
        ...(nextExpiry ? { tokenExpiresAt: nextExpiry } : {}),
      },
    });
    return parsed.data.access_token;
  } catch {
    return current;
  }
}

async function pinnedJsonRequest(
  baseUrl: string,
  pathWithQuery: string,
  options: { method?: "GET" | "POST"; bearerToken?: string; headers?: Record<string, string>; body?: string },
) {
  const target = new URL(pathWithQuery, baseUrl);
  const pinnedIp = await pinnedAddress(publicEndpoint(baseUrl)!);
  const safeFetch = createPinnedFetch(pinnedIp, new URL(baseUrl).origin, options.bearerToken, { allowSafeQuery: true });
  return safeFetch(target.href, {
    method: options.method ?? "GET",
    headers: { Accept: "application/json, text/plain;q=0.8", ...(options.headers ?? {}) },
    ...(options.body ? { body: options.body } : {}),
  });
}

async function executeProviderCall(
  provider: ConnectorProviderId,
  baseUrl: URL,
  auth: { bearerToken?: string; extraHeaders: Record<string, string> },
  queryParams: unknown,
  selectedResources: string[],
  mode: "test" | "mission",
  objectiveQuery?: string,
): Promise<{ status: string; metadata: Prisma.InputJsonValue; text: string; items?: { id: string; label: string; detail?: string }[] }> {
  const kw = extractObjectiveKeywords(objectiveQuery);
  if (provider === "github") {
    if (!auth.bearerToken) throw new ApiError(400, "token_required");
    const ghHeaders = {
      Accept: "application/vnd.github+json",
      "User-Agent": "Meshmind/1.0",
      "X-GitHub-Api-Version": "2022-11-28",
      ...auth.extraHeaders,
    };
    const reposRes = await pinnedJsonRequest("https://api.github.com", "/user/repos?per_page=10&sort=updated", {
      bearerToken: auth.bearerToken,
      headers: ghHeaders,
    });
    if (!reposRes.ok) throw new ApiError(502, reposRes.status === 401 || reposRes.status === 403 ? "remote_auth_rejected" : "remote_http_error");
    const reposRaw = await reposRes.json() as Array<{ full_name?: string; description?: string | null; stargazers_count?: number; open_issues_count?: number }>;
    const repos = Array.isArray(reposRaw) ? reposRaw.slice(0, 10) : [];
    const items = repos.filter(r => r.full_name).map(r => ({
      id: String(r.full_name),
      label: String(r.full_name),
      detail: `${r.stargazers_count ?? 0} stars · ${r.open_issues_count ?? 0} open issues`,
    }));

    const parts: string[] = [`GitHub Repositories (${items.length}):`, ...repos.map(r => `- ${r.full_name}: ${r.description ?? "No description"} (stars: ${r.stargazers_count ?? 0}, open issues: ${r.open_issues_count ?? 0})`)];

    let targetRepos = selectedResources;
    if (mode === "mission" && targetRepos.length === 0 && items.length > 0) {
      const kwTokens = kw.split(/\s+/).filter(Boolean);
      const matched = kwTokens.length
        ? repos.filter(r => kwTokens.some(t => `${r.full_name ?? ""} ${r.description ?? ""}`.toLowerCase().includes(t)))
        : [];
      targetRepos = (matched.length ? matched : repos).slice(0, 2).map(r => String(r.full_name)).filter(Boolean);
    }
    if (mode === "mission" && targetRepos.length > 0) {
      for (const repo of targetRepos.slice(0, 3)) {
        if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) continue;
        const readmeRes = await pinnedJsonRequest("https://api.github.com", `/repos/${repo}/readme`, {
          bearerToken: auth.bearerToken,
          headers: ghHeaders,
        });
        if (readmeRes.ok) {
          const rj = await readmeRes.json() as { content?: string; encoding?: string };
          if (rj.content && rj.encoding === "base64") {
            const decoded = Buffer.from(rj.content.replace(/\s+/g, ""), "base64").toString("utf8");
            parts.push(`\n## README: ${repo}\n${sanitizeText(decoded, 6000).text}`);
          }
        }
        const issuesRes = await pinnedJsonRequest("https://api.github.com", `/repos/${repo}/issues?state=open&per_page=10`, {
          bearerToken: auth.bearerToken,
          headers: ghHeaders,
        });
        if (issuesRes.ok) {
          const issues = await issuesRes.json() as Array<{ number?: number; title?: string; state?: string }>;
          if (Array.isArray(issues) && issues.length) {
            parts.push(`\n## Open Issues: ${repo}\n${issues.slice(0, 10).map(i => `#${i.number}: ${i.title}`).join("\n")}`);
          }
        }
      }
    }

    const text = sanitizeText(parts.join("\n"), 24_000).text;
    return {
      status: `connected (${items.length} repos)`,
      metadata: { provider: "github", availableResources: items, previewSample: text.slice(0, 1800) },
      text,
      items,
    };
  }

  if (provider === "notion") {
    if (!auth.bearerToken) throw new ApiError(400, "token_required");
    const notionHeaders = {
      "Content-Type": "application/json",
      "Notion-Version": "2022-06-28",
      ...auth.extraHeaders,
    };
    let searchFallbackNote = "";
    const searchBody: Record<string, unknown> = { page_size: 10 };
    if (mode === "mission" && kw) searchBody.query = kw;
    let searchRes = await pinnedJsonRequest("https://api.notion.com", "/v1/search", {
      method: "POST",
      bearerToken: auth.bearerToken,
      headers: notionHeaders,
      body: JSON.stringify(searchBody),
    });
    if (!searchRes.ok) throw new ApiError(502, searchRes.status === 401 || searchRes.status === 403 ? "remote_auth_rejected" : "remote_http_error");
    let searchData = await searchRes.json() as { results?: Array<{ id?: string; object?: string; url?: string; properties?: Record<string, { title?: Array<{ plain_text?: string }> }> }> };
    let results = Array.isArray(searchData.results) ? searchData.results.slice(0, 10) : [];
    // If keyword search returned 0 items, fall back cleanly to listing recent authorized items.
    if (mode === "mission" && kw && results.length === 0) {
      searchRes = await pinnedJsonRequest("https://api.notion.com", "/v1/search", {
        method: "POST",
        bearerToken: auth.bearerToken,
        headers: notionHeaders,
        body: JSON.stringify({ page_size: 10 }),
      });
      if (searchRes.ok) {
        searchData = await searchRes.json() as typeof searchData;
        results = Array.isArray(searchData.results) ? searchData.results.slice(0, 10) : [];
        if (results.length > 0) searchFallbackNote = ` (no exact match for "${kw}"; showing recent authorized items)`;
      }
    }
    const items = results.filter(r => r.id).map(r => {
      const titleProp = r.properties ? Object.values(r.properties).find(p => Array.isArray(p?.title)) : undefined;
      const title = titleProp?.title?.map(t => t.plain_text ?? "").join("").trim() || r.object || "Notion item";
      return { id: String(r.id), label: title, detail: r.object ?? "page", ...(r.url ? { url: r.url } : {}) };
    });
    const parts: string[] = [`Notion Shared Items (${items.length})${searchFallbackNote}:`, ...items.map(i => `- ${i.label} (${i.id})`)];
    // Auto-select matching authorized pages during missions even when the user didn't pre-pin IDs.
    let targetIds = selectedResources;
    if (mode === "mission" && targetIds.length === 0 && items.length > 0) {
      const kwTokens = kw.split(/\s+/).filter(Boolean);
      const matched = kwTokens.length
        ? items.filter(i => kwTokens.some(t => i.label.toLowerCase().includes(t)))
        : [];
      targetIds = (matched.length ? matched : items).slice(0, 3).map(i => i.id);
    }
    if (mode === "mission" && targetIds.length > 0) {
      for (const pageId of targetIds.slice(0, 3)) {
        if (!/^[A-Za-z0-9-]{8,64}$/.test(pageId)) continue;
        const pageMeta = items.find(i => i.id === pageId);
        const blkRes = await pinnedJsonRequest("https://api.notion.com", `/v1/blocks/${pageId}/children?page_size=100`, {
          bearerToken: auth.bearerToken,
          headers: notionHeaders,
        });
        if (blkRes.ok) {
          const pageText = extractNotionPlainText(await blkRes.json());
          if (pageText) parts.push(`\n## Notion Page: ${pageMeta?.label ?? pageId} (${pageId})\n${sanitizeText(pageText, 8000).text}`);
        }
      }
    }
    const text = sanitizeText(parts.join("\n"), 24_000).text;
    return {
      status: `connected (${items.length} pages)`,
      metadata: { provider: "notion", availableResources: items, previewSample: text.slice(0, 1800) },
      text,
      items,
    };
  }

  if (provider === "slack") {
    if (!auth.bearerToken) throw new ApiError(400, "token_required");
    const listRes = await pinnedJsonRequest("https://slack.com", "/api/conversations.list?types=public_channel&limit=15", {
      bearerToken: auth.bearerToken,
      headers: auth.extraHeaders,
    });
    if (!listRes.ok) throw new ApiError(502, "remote_http_error");
    const listJson = await listRes.json() as { ok?: boolean; error?: string; channels?: Array<{ id?: string; name?: string; num_members?: number }> };
    if (!listJson.ok) throw new ApiError(502, listJson.error === "invalid_auth" || listJson.error === "not_authed" ? "remote_auth_rejected" : "remote_http_error");
    const channels = Array.isArray(listJson.channels) ? listJson.channels.slice(0, 15) : [];
    const items = channels.filter(c => c.id).map(c => ({
      id: String(c.id),
      label: `#${c.name ?? c.id}`,
      detail: `${c.num_members ?? 0} members`,
    }));
    const parts: string[] = [`Slack Public Channels (${items.length}):`, ...items.map(c => `- ${c.label} (${c.id})`)];
    if (mode === "mission" && selectedResources.length > 0) {
      for (const chId of selectedResources.slice(0, 3)) {
        if (!/^[CG][A-Z0-9]{6,20}$/.test(chId)) continue;
        const histRes = await pinnedJsonRequest("https://slack.com", `/api/conversations.history?channel=${encodeURIComponent(chId)}&limit=20`, {
          bearerToken: auth.bearerToken,
          headers: auth.extraHeaders,
        });
        if (histRes.ok) {
          const hj = await histRes.json() as { ok?: boolean; messages?: Array<{ text?: string; ts?: string }> };
          if (hj.ok && Array.isArray(hj.messages)) {
            const lines = hj.messages.map(m => sanitizeText(m.text ?? "", 400).text).filter(Boolean);
            if (lines.length) parts.push(`\n## Channel ${chId}\n${lines.join("\n")}`);
          }
        }
      }
    }
    const text = sanitizeText(parts.join("\n"), 24_000).text;
    return {
      status: `connected (${items.length} channels)`,
      metadata: { provider: "slack", availableResources: items, previewSample: text.slice(0, 1800) },
      text,
      items,
    };
  }

  if (provider === "google_drive") {
    if (!auth.bearerToken) throw new ApiError(400, "token_required");
    const safeKw = kw.replace(/'/g, "").trim();
    let searchFallbackNote = "";
    const drivePath = mode === "mission" && safeKw
      ? `/drive/v3/files?pageSize=20&q=${encodeURIComponent(`name contains '${safeKw.split(" ")[0]}' and trashed = false`)}&fields=files(id,name,mimeType,modifiedTime)`
      : "/drive/v3/files?pageSize=20&q=trashed%20%3D%20false&fields=files(id,name,mimeType,modifiedTime)";
    let listRes = await pinnedJsonRequest("https://www.googleapis.com", drivePath, {
      bearerToken: auth.bearerToken,
      headers: auth.extraHeaders,
    });
    if (!listRes.ok) throw new ApiError(502, listRes.status === 401 || listRes.status === 403 ? "remote_auth_rejected" : "remote_http_error");
    let dj = await listRes.json() as { files?: Array<{ id?: string; name?: string; mimeType?: string }> };
    let files = Array.isArray(dj.files) ? dj.files.slice(0, 20) : [];
    // Fall back to recent non-trashed files if keyword match returned nothing.
    if (mode === "mission" && safeKw && files.length === 0) {
      listRes = await pinnedJsonRequest("https://www.googleapis.com", "/drive/v3/files?pageSize=20&q=trashed%20%3D%20false&fields=files(id,name,mimeType,modifiedTime)", {
        bearerToken: auth.bearerToken,
        headers: auth.extraHeaders,
      });
      if (listRes.ok) {
        dj = await listRes.json() as typeof dj;
        files = Array.isArray(dj.files) ? dj.files.slice(0, 20) : [];
        if (files.length > 0) searchFallbackNote = ` (no filename match for "${safeKw.split(" ")[0]}"; showing recent files)`;
      }
    }
    const items = files.filter(f => f.id).map(f => ({
      id: String(f.id),
      label: String(f.name ?? f.id),
      detail: String(f.mimeType ?? "file"),
    }));
    const parts: string[] = [`Google Drive Files (${items.length})${searchFallbackNote}:`, ...items.map(f => `- ${f.label} (${f.id}) [${f.detail}]`)];
    let targetFileIds = selectedResources;
    if (mode === "mission" && targetFileIds.length === 0 && items.length > 0) {
      targetFileIds = items.slice(0, 3).map(f => f.id);
    }
    if (mode === "mission" && targetFileIds.length > 0) {
      for (const fileId of targetFileIds.slice(0, 3)) {
        if (!/^[A-Za-z0-9_-]{8,120}$/.test(fileId)) continue;
        const meta = files.find(f => f.id === fileId);
        const mime = meta?.mimeType ?? "";
        const path = mime === "application/vnd.google-apps.document"
          ? `/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`
          : mime === "application/vnd.google-apps.spreadsheet"
            ? `/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/csv`
            : mime === "application/vnd.google-apps.presentation"
              ? `/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`
              : mime.startsWith("application/vnd.google-apps.")
                ? null
                : `/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
        if (!path) continue;
        const fileRes = await pinnedJsonRequest("https://www.googleapis.com", path, {
          bearerToken: auth.bearerToken,
          headers: auth.extraHeaders,
        });
        if (fileRes.ok) {
          const content = sanitizeText(await fileRes.text(), 8000).text;
          parts.push(`\n## Drive File: ${meta?.name ?? fileId}\n${content}`);
        }
      }
    }
    const text = sanitizeText(parts.join("\n"), 24_000).text;
    return {
      status: `connected (${items.length} files)`,
      metadata: { provider: "google_drive", availableResources: items, previewSample: text.slice(0, 1800) },
      text,
      items,
    };
  }

  if (provider === "gmail") {
    if (!auth.bearerToken) throw new ApiError(400, "token_required");
    let searchFallbackNote = "";
    const gmailPath = mode === "mission" && kw
      ? `/gmail/v1/users/me/messages?maxResults=10&q=${encodeURIComponent(kw)}`
      : "/gmail/v1/users/me/messages?maxResults=10";
    let listRes = await pinnedJsonRequest("https://gmail.googleapis.com", gmailPath, {
      bearerToken: auth.bearerToken,
      headers: auth.extraHeaders,
    });
    if (!listRes.ok) throw new ApiError(502, listRes.status === 401 || listRes.status === 403 ? "remote_auth_rejected" : "remote_http_error");
    let gj = await listRes.json() as { messages?: Array<{ id?: string }> };
    let msgIds = (Array.isArray(gj.messages) ? gj.messages : []).map(m => m.id).filter((id): id is string => typeof id === "string").slice(0, 5);
    if (mode === "mission" && kw && msgIds.length === 0) {
      listRes = await pinnedJsonRequest("https://gmail.googleapis.com", "/gmail/v1/users/me/messages?maxResults=10", {
        bearerToken: auth.bearerToken,
        headers: auth.extraHeaders,
      });
      if (listRes.ok) {
        gj = await listRes.json() as typeof gj;
        msgIds = (Array.isArray(gj.messages) ? gj.messages : []).map(m => m.id).filter((id): id is string => typeof id === "string").slice(0, 5);
        if (msgIds.length > 0) searchFallbackNote = ` (no match for "${kw}"; showing recent messages)`;
      }
    }
    const items: { id: string; label: string; detail?: string }[] = [];
    const parts: string[] = [`Gmail Recent Messages (read-only, ${msgIds.length})${searchFallbackNote}:`];
    for (const msgId of msgIds) {
      const mr = await pinnedJsonRequest("https://gmail.googleapis.com", `/gmail/v1/users/me/messages/${encodeURIComponent(msgId)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`, {
        bearerToken: auth.bearerToken,
        headers: auth.extraHeaders,
      });
      if (mr.ok) {
        const md = await mr.json() as { snippet?: string; payload?: { headers?: Array<{ name?: string; value?: string }> } };
        const hdrs = md.payload?.headers ?? [];
        const subject = hdrs.find(h => h.name === "Subject")?.value ?? "(no subject)";
        const from = hdrs.find(h => h.name === "From")?.value ?? "unknown";
        items.push({ id: msgId, label: subject, detail: from });
        parts.push(`- ${subject} (from ${from}): ${sanitizeText(md.snippet ?? "", 300).text}`);
      }
    }
    const text = sanitizeText(parts.join("\n"), 24_000).text;
    return {
      status: `connected (${items.length} messages)`,
      metadata: { provider: "gmail", availableResources: items, previewSample: text.slice(0, 1800) },
      text,
      items,
    };
  }

  // Default: custom_rest
  const pinnedIp = await pinnedAddress(baseUrl);
  const safeFetch = createPinnedFetch(pinnedIp, baseUrl.origin, auth.bearerToken, { allowSafeQuery: true });
  const fullUrl = appendSafeQueryParams(baseUrl, queryParams);
  const res = await safeFetch(fullUrl, {
    method: "GET",
    headers: { Accept: "application/json, text/plain;q=0.8", ...auth.extraHeaders },
  });
  if (!res.ok) {
    throw new ApiError(502, res.status === 401 || res.status === 403 ? "remote_auth_rejected" : "remote_http_error");
  }
  const bodyText = sanitizeText(await res.text(), 24_000).text;
  return {
    status: `HTTP ${res.status}`,
    metadata: {
      provider: "custom_rest",
      httpStatus: res.status,
      contentType: res.headers.get("content-type") ?? "unknown",
      previewLength: bodyText.length,
      previewSample: bodyText.slice(0, 2000),
    },
    text: bodyText,
  };
}

async function logActivity(
  sessionId: string,
  connectionId: string | null,
  kind: string,
  action: string,
  target: string,
  outcome: "success" | "failed" | "denied",
  detail?: string,
) {
  await db().connectionActivity.create({
    data: {
      sessionId,
      connectionId,
      kind: kind.slice(0, 16),
      action: action.slice(0, 48),
      target: target.slice(0, 160),
      outcome,
      detail: detail?.slice(0, 240) ?? null,
    },
  });
}

export async function listConnections(sessionId: string) {
  const rows = await db().connection.findMany({
    where: { sessionId },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  return rows.map(safeConnectionDto);
}

export async function listConnectionActivity(sessionId: string) {
  const rows = await db().connectionActivity.findMany({
    where: { sessionId },
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  return rows.map(r => ({
    id: r.id,
    connectionId: r.connectionId,
    kind: r.kind,
    action: r.action,
    target: r.target,
    outcome: r.outcome,
    detail: r.detail,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createConnection(sessionId: string, input: z.infer<typeof createConnectionSchema>) {
  const url = publicEndpoint(input.url);
  if (!url) throw new ApiError(400, "invalid_public_https_endpoint");
  const count = await db().connection.count({ where: { sessionId } });
  if (count >= 25) throw new ApiError(429, "connection_limit_reached");

  const id = randomUUID();
  const keySecret = requireBackendConfig().keySecret;
  const encryptedToken = input.token ? encryptKey(input.token, `conn:${sessionId}:${id}`, keySecret) : null;
  const encryptedHeaders = input.customHeaders && Object.keys(input.customHeaders).length
    ? encryptKey(JSON.stringify(input.customHeaders), `conn-hdr:${sessionId}:${id}`, keySecret)
    : null;

  const created = await db().connection.create({
    data: {
      id,
      sessionId,
      name: input.name,
      description: input.description,
      kind: input.kind,
      provider: input.provider,
      url: url.href,
      authType: input.authType,
      authHeaderName: input.authHeaderName ?? null,
      encryptedToken,
      hasToken: !!encryptedToken,
      encryptedHeaders,
      hasHeaders: !!encryptedHeaders,
      ...(input.queryParams ? { queryParams: input.queryParams as Prisma.InputJsonValue } : {}),
      ...(input.selectedResources ? { selectedResources: input.selectedResources as Prisma.InputJsonValue } : {}),
      permissions: input.permissions,
      enabled: true,
      authorizedForMissions: input.authorizedForMissions,
      status: "disconnected",
    },
  });
  await logActivity(sessionId, id, input.provider, "created", url.hostname, "success", `Auth: ${input.authType}`);
  return safeConnectionDto(created);
}

export async function updateConnection(sessionId: string, id: string, input: z.infer<typeof updateConnectionSchema>) {
  const existing = await db().connection.findFirst({ where: { id, sessionId } });
  if (!existing) throw new ApiError(404, "connection_not_found");
  const keySecret = requireBackendConfig().keySecret;

  const data: Prisma.ConnectionUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description;
  if (input.url !== undefined) {
    const validated = publicEndpoint(input.url);
    if (!validated) throw new ApiError(400, "invalid_public_https_endpoint");
    data.url = validated.href;
  }
  if (input.authType !== undefined) data.authType = input.authType;
  if (input.authHeaderName !== undefined) data.authHeaderName = input.authHeaderName;
  if (input.enabled !== undefined) {
    data.enabled = input.enabled;
    if (!input.enabled) data.status = "disconnected";
  }
  if (input.authorizedForMissions !== undefined) data.authorizedForMissions = input.authorizedForMissions;
  if (input.permissions !== undefined) data.permissions = input.permissions;
  if (input.queryParams !== undefined) {
    data.queryParams = input.queryParams ? (input.queryParams as Prisma.InputJsonValue) : undefined;
  }
  if (input.selectedResources !== undefined) {
    data.selectedResources = input.selectedResources ? (input.selectedResources as Prisma.InputJsonValue) : undefined;
  }
  if (input.allowedTools !== undefined) {
    const baseMeta = existing.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
      ? (existing.metadata as Record<string, unknown>)
      : {};
    data.metadata = { ...baseMeta, allowedTools: [...new Set(input.allowedTools)] } as Prisma.InputJsonValue;
  }
  if (input.disconnect) {
    data.encryptedToken = null;
    data.hasToken = false;
    data.encryptedRefreshToken = null;
    data.tokenExpiresAt = null;
    data.encryptedHeaders = null;
    data.hasHeaders = false;
    data.enabled = false;
    data.authorizedForMissions = false;
    data.status = "disconnected";
    data.lastStatus = "disconnected";
  } else {
    if (input.token === null) {
      data.encryptedToken = null;
      data.hasToken = false;
    } else if (input.token !== undefined) {
      data.encryptedToken = encryptKey(input.token, `conn:${sessionId}:${id}`, keySecret);
      data.hasToken = true;
      data.enabled = true;
    }
    if (input.customHeaders === null) {
      data.encryptedHeaders = null;
      data.hasHeaders = false;
    } else if (input.customHeaders !== undefined) {
      data.encryptedHeaders = Object.keys(input.customHeaders).length
        ? encryptKey(JSON.stringify(input.customHeaders), `conn-hdr:${sessionId}:${id}`, keySecret)
        : null;
      data.hasHeaders = Object.keys(input.customHeaders).length > 0;
    }
  }

  const updated = await db().connection.update({ where: { id }, data });
  await logActivity(sessionId, id, existing.provider, input.disconnect ? "disconnected" : "updated", new URL(existing.url).hostname, "success",
    input.disconnect ? "Disconnected and credentials cleared" : input.enabled === false ? "Connection disabled" : input.authorizedForMissions === false ? "Mission access revoked" : "Configuration updated");
  return safeConnectionDto(updated);
}

export async function deleteConnection(sessionId: string, id: string) {
  const existing = await db().connection.findFirst({ where: { id, sessionId } });
  if (!existing) throw new ApiError(404, "connection_not_found");
  await db().connection.delete({ where: { id } });
  await logActivity(sessionId, null, existing.provider, "deleted", existing.name, "success", "Connection and encrypted credentials removed");
}

export async function testSavedConnection(sessionId: string, id: string) {
  const conn = await db().connection.findFirst({ where: { id, sessionId } });
  if (!conn) throw new ApiError(404, "connection_not_found");
  if (!conn.enabled) throw new ApiError(409, "connection_disabled");
  const url = publicEndpoint(conn.url);
  if (!url) throw new ApiError(400, "invalid_public_https_endpoint");
  await reserveConnection(sessionId);

  const auth = buildRestAuthHeaders(sessionId, conn);
  const selected = Array.isArray(conn.selectedResources)
    ? conn.selectedResources.filter((x): x is string => typeof x === "string")
    : [];
  const providerId = (conn.provider || (conn.kind === "mcp" ? "custom_mcp" : "custom_rest")) as ConnectorProviderId;

  try {
    let metadata: Prisma.InputJsonValue;
    let status = "ok";
    let dataPreview: string | undefined;

    if (conn.kind === "mcp") {
      const info = await inspectMcpServer(url.href, auth.bearerToken);
      const existingMeta = conn.metadata && typeof conn.metadata === "object" && !Array.isArray(conn.metadata)
        ? (conn.metadata as Record<string, unknown>)
        : {};
      const priorAllowed = Array.isArray(existingMeta.allowedTools)
        ? existingMeta.allowedTools.filter((item): item is string => typeof item === "string")
        : [];
      metadata = { ...info, allowedTools: priorAllowed } as unknown as Prisma.InputJsonValue;
      status = `connected (${info.tools.length} tools)`;
    } else {
      const result = await executeProviderCall(providerId, url, auth, conn.queryParams, selected, "test");
      metadata = result.metadata;
      status = result.status;
      dataPreview = result.text.slice(0, 2000);
    }

    const updated = await db().connection.update({
      where: { id: conn.id },
      data: { lastTestedAt: new Date(), lastStatus: status.slice(0, 40), status: "connected", metadata },
    });
    await db().integrationEvent.create({ data: { sessionId, kind: conn.kind, outcome: "success" } });
    await logActivity(sessionId, conn.id, providerId, "test", url.hostname, "success", status);
    return { connection: safeConnectionDto(updated), status, metadata, ...(dataPreview !== undefined ? { dataPreview } : {}) };
  } catch (err) {
    const code = err instanceof ApiError ? err.code : "remote_invalid_response";
    await db().connection.update({
      where: { id: conn.id },
      data: { lastTestedAt: new Date(), lastStatus: code.slice(0, 40), status: "error" },
    });
    await db().integrationEvent.create({ data: { sessionId, kind: conn.kind, outcome: "failed" } });
    await logActivity(sessionId, conn.id, providerId, "test", url.hostname, "failed", code);
    if (err instanceof ApiError) throw err;
    throw new ApiError(502, "remote_invalid_response");
  }
}

export async function executeAuthorizedConnectionRead(
  sessionId: string,
  connectionId: string,
  authorizedIds: readonly string[],
  options?: { toolName?: string; toolArgs?: Record<string, unknown>; resourceUri?: string; objectiveQuery?: string },
): Promise<{ sourceName: string; kind: "api" | "mcp"; provider: ConnectorProviderId; text: string }> {
  if (!authorizedIds.includes(connectionId)) {
    await logActivity(sessionId, connectionId, "policy", "mission_read", connectionId, "denied", "Connection not authorized for this mission");
    throw new ApiError(403, "connection_not_authorized");
  }
  const conn = await db().connection.findFirst({ where: { id: connectionId, sessionId } });
  if (!conn || !conn.enabled || !conn.authorizedForMissions) {
    await logActivity(sessionId, conn?.id ?? null, conn?.provider ?? "policy", "mission_read", conn?.name ?? connectionId, "denied", "Connection disabled or unauthorized");
    throw new ApiError(403, "connection_not_authorized");
  }
  if (!conn.permissions.includes("read") && !conn.permissions.includes("call_readonly_tools") && !conn.permissions.includes("read_resources")) {
    await logActivity(sessionId, conn.id, conn.provider, "mission_read", conn.name, "denied", "Missing read permission");
    throw new ApiError(403, "connection_permission_denied");
  }

  const url = publicEndpoint(conn.url);
  if (!url) throw new ApiError(400, "invalid_public_https_endpoint");
  await reserveConnection(sessionId);
  const refreshedToken = await refreshGoogleTokenIfExpired(sessionId, conn);
  const rawAuth = buildRestAuthHeaders(sessionId, conn);
  const auth = refreshedToken ? { ...rawAuth, bearerToken: refreshedToken } : rawAuth;
  const selected = Array.isArray(conn.selectedResources)
    ? conn.selectedResources.filter((x): x is string => typeof x === "string")
    : [];
  const providerId = (conn.provider || (conn.kind === "mcp" ? "custom_mcp" : "custom_rest")) as ConnectorProviderId;

  try {
    if (conn.kind === "api") {
      if (!conn.permissions.includes("read")) throw new ApiError(403, "connection_permission_denied");
      const result = await executeProviderCall(providerId, url, auth, conn.queryParams, selected, "mission", options?.objectiveQuery);
      await logActivity(sessionId, conn.id, providerId, "mission_read", url.hostname, "success", `Read ${result.text.length} chars`);
      return { sourceName: conn.name, kind: "api", provider: providerId, text: result.text };
    }

    if (options?.resourceUri) {
      if (!conn.permissions.includes("read_resources")) throw new ApiError(403, "connection_permission_denied");
      const res = await readMcpResource(url.href, options.resourceUri, auth.bearerToken);
      await logActivity(sessionId, conn.id, "mcp", "resource_read", options.resourceUri.slice(0, 120), "success", `Read ${res.text.length} chars`);
      return { sourceName: `${conn.name}:${options.resourceUri}`, kind: "mcp", provider: "custom_mcp", text: res.text };
    }

    const metaObj = conn.metadata && typeof conn.metadata === "object" && !Array.isArray(conn.metadata)
      ? (conn.metadata as Record<string, unknown>)
      : {};
    const authorizedTools = Array.isArray(metaObj.allowedTools)
      ? metaObj.allowedTools.filter((item): item is string => typeof item === "string")
      : [];

    if (options?.toolName) {
      if (!conn.permissions.includes("call_readonly_tools")) throw new ApiError(403, "connection_permission_denied");
      if (!authorizedTools.includes(options.toolName)) {
        await logActivity(sessionId, conn.id, "mcp", "tool_call", options.toolName, "denied", "Tool is not in explicit connection allowlist");
        throw new ApiError(403, "tool_not_explicitly_authorized");
      }
      const output = await callMcpReadTool(url.href, options.toolName, options.toolArgs ?? {}, auth.bearerToken, { authorizedTools });
      const text = output.text || JSON.stringify(output.structured ?? {}).slice(0, 24_000);
      await logActivity(sessionId, conn.id, "mcp", "tool_call", options.toolName, "success", `Read ${text.length} chars`);
      return { sourceName: `${conn.name}:${options.toolName}`, kind: "mcp", provider: "custom_mcp", text };
    }

    const meta = await inspectMcpServer(url.href, auth.bearerToken);
    // If the user explicitly allowlisted zero-arg read-only tools, automatically execute the first authorized tool to pull real mission context!
    const autoCallable = meta.tools.find(t => t.readOnlyDeclared && !t.hasRequiredArgs && authorizedTools.includes(t.name));
    if (autoCallable && conn.permissions.includes("call_readonly_tools")) {
      const output = await callMcpReadTool(url.href, autoCallable.name, {}, auth.bearerToken, { authorizedTools });
      const text = output.text || JSON.stringify(output.structured ?? {}).slice(0, 24_000);
      await logActivity(sessionId, conn.id, "mcp", "tool_call", autoCallable.name, "success", `Mission read ${text.length} chars`);
      return { sourceName: `${conn.name}:${autoCallable.name}`, kind: "mcp", provider: "custom_mcp", text };
    }
    const summaryText = JSON.stringify({ server: meta.serverName, tools: meta.tools.map(t => t.name), resources: meta.resources.map(r => r.name) });
    await logActivity(sessionId, conn.id, "mcp", "discover", url.hostname, "success", `${meta.tools.length} tools`);
    return { sourceName: conn.name, kind: "mcp", provider: "custom_mcp", text: summaryText };
  } catch (err) {
    const code = err instanceof ApiError ? err.code : "remote_invalid_response";
    await logActivity(sessionId, conn.id, providerId, "mission_read", conn.name, "failed", code);
    throw err;
  }
}
