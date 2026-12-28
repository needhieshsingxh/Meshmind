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

export const createConnectionSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(240).default(""),
  kind: z.enum(["api", "mcp"]),
  url: z.string().trim().max(700),
  token: z.string().regex(/^[\x21-\x7e]{1,1024}$/).optional(),
  permissions: z.array(z.enum(["read", "list_tools", "read_resources", "call_readonly_tools"])).min(1).max(4).default(["read"]),
  authorizedForMissions: z.boolean().default(false),
  consent: z.literal(true),
}).strict();

export const updateConnectionSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(240).optional(),
  enabled: z.boolean().optional(),
  authorizedForMissions: z.boolean().optional(),
  permissions: z.array(z.enum(["read", "list_tools", "read_resources", "call_readonly_tools"])).min(1).max(4).optional(),
  allowedTools: z.array(z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/)).max(30).optional(),
  token: z.string().regex(/^[\x21-\x7e]{1,1024}$/).nullable().optional(),
}).strict();

function safeConnectionDto(row: {
  id: string;
  name: string;
  description: string;
  kind: string;
  url: string;
  hasToken: boolean;
  permissions: string[];
  enabled: boolean;
  authorizedForMissions: boolean;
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
    url: row.url,
    hasToken: row.hasToken,
    permissions: row.permissions,
    enabled: row.enabled,
    authorizedForMissions: row.authorizedForMissions,
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastStatus: row.lastStatus,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type ConnectionDto = ReturnType<typeof safeConnectionDto>;

export function googleDriveOAuthStatus(env: Record<string, string | undefined> = process.env) {
  const credentialsPresent = !!(
    env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
    env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() &&
    env.GOOGLE_OAUTH_REDIRECT_URI?.trim()
  );
  // Google Drive remains explicitly unavailable until an actual PKCE OAuth flow is implemented and verified.
  return {
    provider: "google_drive",
    configured: false,
    available: false,
    credentialsPresent,
    scopes: ["https://www.googleapis.com/auth/drive.readonly"],
    setupNote: credentialsPresent
      ? "Unavailable — OAuth environment variables are present, but the PKCE OAuth callback/token flow is not yet implemented and verified in this build."
      : "Unavailable — OAuth PKCE flow is not implemented in this build. Use CSV/JSON/TXT/MD/PDF uploads or HTTPS REST/MCP connections instead.",
  };
}

function decryptConnToken(sessionId: string, connId: string, encrypted: string | null): string | undefined {
  if (!encrypted) return undefined;
  return decryptKey(encrypted, `conn:${sessionId}:${connId}`, requireBackendConfig().keySecret);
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
    take: 40,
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
  if (count >= 20) throw new ApiError(429, "connection_limit_reached");

  const id = randomUUID();
  const encryptedToken = input.token
    ? encryptKey(input.token, `conn:${sessionId}:${id}`, requireBackendConfig().keySecret)
    : null;

  const created = await db().connection.create({
    data: {
      id,
      sessionId,
      name: input.name,
      description: input.description,
      kind: input.kind,
      url: url.href,
      encryptedToken,
      hasToken: !!encryptedToken,
      permissions: input.permissions,
      enabled: true,
      authorizedForMissions: input.authorizedForMissions,
    },
  });
  await logActivity(sessionId, id, input.kind, "created", url.hostname, "success", input.authorizedForMissions ? "Authorized for missions" : "Created without mission access");
  return safeConnectionDto(created);
}

export async function updateConnection(sessionId: string, id: string, input: z.infer<typeof updateConnectionSchema>) {
  const existing = await db().connection.findFirst({ where: { id, sessionId } });
  if (!existing) throw new ApiError(404, "connection_not_found");

  const data: Prisma.ConnectionUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description;
  if (input.enabled !== undefined) data.enabled = input.enabled;
  if (input.authorizedForMissions !== undefined) data.authorizedForMissions = input.authorizedForMissions;
  if (input.permissions !== undefined) data.permissions = input.permissions;
  if (input.allowedTools !== undefined) {
    const baseMeta = existing.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
      ? (existing.metadata as Record<string, unknown>)
      : {};
    data.metadata = { ...baseMeta, allowedTools: [...new Set(input.allowedTools)] } as Prisma.InputJsonValue;
  }
  if (input.token === null) {
    data.encryptedToken = null;
    data.hasToken = false;
  } else if (input.token !== undefined) {
    data.encryptedToken = encryptKey(input.token, `conn:${sessionId}:${id}`, requireBackendConfig().keySecret);
    data.hasToken = true;
  }

  const updated = await db().connection.update({ where: { id }, data });
  await logActivity(sessionId, id, existing.kind, "updated", new URL(existing.url).hostname, "success",
    input.enabled === false ? "Connection disabled" : input.authorizedForMissions === false ? "Mission access revoked" : "Configuration updated");
  return safeConnectionDto(updated);
}

export async function deleteConnection(sessionId: string, id: string) {
  const existing = await db().connection.findFirst({ where: { id, sessionId } });
  if (!existing) throw new ApiError(404, "connection_not_found");
  await db().connection.delete({ where: { id } });
  await logActivity(sessionId, null, existing.kind, "deleted", existing.name, "success", "Connection and encrypted token removed");
}

export async function testSavedConnection(sessionId: string, id: string) {
  const conn = await db().connection.findFirst({ where: { id, sessionId } });
  if (!conn) throw new ApiError(404, "connection_not_found");
  if (!conn.enabled) throw new ApiError(409, "connection_disabled");
  const url = publicEndpoint(conn.url);
  if (!url) throw new ApiError(400, "invalid_public_https_endpoint");
  await reserveConnection(sessionId);

  const token = decryptConnToken(sessionId, conn.id, conn.encryptedToken);
  try {
    let metadata: Prisma.InputJsonValue;
    let status = "ok";
    if (conn.kind === "mcp") {
      const info = await inspectMcpServer(url.href, token);
      metadata = info as unknown as Prisma.InputJsonValue;
      status = `connected (${info.tools.length} tools)`;
    } else {
      const pinnedIp = await pinnedAddress(url);
      const safeFetch = createPinnedFetch(pinnedIp, url.origin, token);
      const res = await safeFetch(url.href, {
        method: "GET",
        headers: { Accept: "application/json, text/plain;q=0.8" },
      });
      if (!res.ok) {
        throw new ApiError(502, res.status === 401 || res.status === 403 ? "remote_auth_rejected" : "remote_http_error");
      }
      const bodyText = (await res.text()).slice(0, 8_000);
      metadata = {
        httpStatus: res.status,
        contentType: res.headers.get("content-type") ?? "unknown",
        previewLength: bodyText.length,
      };
      status = `HTTP ${res.status}`;
    }

    const updated = await db().connection.update({
      where: { id: conn.id },
      data: { lastTestedAt: new Date(), lastStatus: status.slice(0, 40), metadata },
    });
    await db().integrationEvent.create({ data: { sessionId, kind: conn.kind, outcome: "success" } });
    await logActivity(sessionId, conn.id, conn.kind, "test", url.hostname, "success", status);
    return { connection: safeConnectionDto(updated), status, metadata };
  } catch (err) {
    const code = err instanceof ApiError ? err.code : "remote_invalid_response";
    await db().connection.update({
      where: { id: conn.id },
      data: { lastTestedAt: new Date(), lastStatus: code.slice(0, 40) },
    });
    await db().integrationEvent.create({ data: { sessionId, kind: conn.kind, outcome: "failed" } });
    await logActivity(sessionId, conn.id, conn.kind, "test", url.hostname, "failed", code);
    if (err instanceof ApiError) throw err;
    throw new ApiError(502, "remote_invalid_response");
  }
}

export async function executeAuthorizedConnectionRead(
  sessionId: string,
  connectionId: string,
  authorizedIds: readonly string[],
  options?: { toolName?: string; toolArgs?: Record<string, unknown>; resourceUri?: string },
): Promise<{ sourceName: string; kind: "api" | "mcp"; text: string }> {
  // Always verify authorization on EVERY call, not only at connection creation.
  if (!authorizedIds.includes(connectionId)) {
    await logActivity(sessionId, connectionId, "policy", "mission_read", connectionId, "denied", "Connection not authorized for this mission");
    throw new ApiError(403, "connection_not_authorized");
  }
  const conn = await db().connection.findFirst({ where: { id: connectionId, sessionId } });
  if (!conn || !conn.enabled || !conn.authorizedForMissions) {
    await logActivity(sessionId, conn?.id ?? null, conn?.kind ?? "policy", "mission_read", conn?.name ?? connectionId, "denied", "Connection disabled or unauthorized");
    throw new ApiError(403, "connection_not_authorized");
  }
  if (!conn.permissions.includes("read") && !conn.permissions.includes("call_readonly_tools") && !conn.permissions.includes("read_resources")) {
    await logActivity(sessionId, conn.id, conn.kind, "mission_read", conn.name, "denied", "Missing read permission");
    throw new ApiError(403, "connection_permission_denied");
  }

  const url = publicEndpoint(conn.url);
  if (!url) throw new ApiError(400, "invalid_public_https_endpoint");
  await reserveConnection(sessionId);
  const token = decryptConnToken(sessionId, conn.id, conn.encryptedToken);

  try {
    if (conn.kind === "api") {
      if (!conn.permissions.includes("read")) throw new ApiError(403, "connection_permission_denied");
      const pinnedIp = await pinnedAddress(url);
      const safeFetch = createPinnedFetch(pinnedIp, url.origin, token);
      const res = await safeFetch(url.href, { method: "GET", headers: { Accept: "application/json, text/plain" } });
      if (!res.ok) throw new ApiError(502, "remote_http_error");
      const cleaned = sanitizeText(await res.text(), 24_000).text;
      await logActivity(sessionId, conn.id, "api", "mission_read", url.hostname, "success", `Read ${cleaned.length} chars`);
      return { sourceName: conn.name, kind: "api", text: cleaned };
    }

    if (options?.resourceUri) {
      if (!conn.permissions.includes("read_resources")) throw new ApiError(403, "connection_permission_denied");
      const res = await readMcpResource(url.href, options.resourceUri, token);
      await logActivity(sessionId, conn.id, "mcp", "resource_read", options.resourceUri.slice(0, 120), "success", `Read ${res.text.length} chars`);
      return { sourceName: `${conn.name}:${options.resourceUri}`, kind: "mcp", text: res.text };
    }

    if (options?.toolName) {
      if (!conn.permissions.includes("call_readonly_tools")) throw new ApiError(403, "connection_permission_denied");
      const metaObj = conn.metadata && typeof conn.metadata === "object" && !Array.isArray(conn.metadata)
        ? (conn.metadata as Record<string, unknown>)
        : {};
      const authorizedTools = Array.isArray(metaObj.allowedTools)
        ? metaObj.allowedTools.filter((item): item is string => typeof item === "string")
        : [];
      if (!authorizedTools.includes(options.toolName)) {
        await logActivity(sessionId, conn.id, "mcp", "tool_call", options.toolName, "denied", "Tool is not in explicit connection allowlist");
        throw new ApiError(403, "tool_not_explicitly_authorized");
      }
      const output = await callMcpReadTool(url.href, options.toolName, options.toolArgs ?? {}, token, { authorizedTools });
      const text = output.text || JSON.stringify(output.structured ?? {}).slice(0, 24_000);
      await logActivity(sessionId, conn.id, "mcp", "tool_call", options.toolName, "success", `Read ${text.length} chars`);
      return { sourceName: `${conn.name}:${options.toolName}`, kind: "mcp", text };
    }

    const meta = await inspectMcpServer(url.href, token);
    const summaryText = JSON.stringify({ server: meta.serverName, tools: meta.tools.map(t => t.name), resources: meta.resources.map(r => r.name) });
    await logActivity(sessionId, conn.id, "mcp", "discover", url.hostname, "success", `${meta.tools.length} tools`);
    return { sourceName: conn.name, kind: "mcp", text: summaryText };
  } catch (err) {
    const code = err instanceof ApiError ? err.code : "remote_invalid_response";
    await logActivity(sessionId, conn.id, conn.kind, "mission_read", conn.name, "failed", code);
    throw err;
  }
}
