import "server-only";
import { request as httpsRequest } from "node:https";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import { publicEndpoint } from "@/domain/customer-connectors";
import { pinnedAddress } from "./customer-connectors";
import { ApiError } from "./config";

const schemaValidator = new AjvJsonSchemaValidator();
const BLOCKED_TOOL_NAME_PATTERN = /(?:delete|remove|drop|send|email|post|publish|pay|spend|exec|shell|sql|write|update|create|mutate|modify|transfer|invoke)/i;

export function validateRemoteToolArgs(inputSchema: unknown, toolArgs: Record<string, unknown>): { ok: true } | { ok: false; error: string } {
  if (!inputSchema || typeof inputSchema !== "object" || Array.isArray(inputSchema)) {
    return { ok: false, error: "Remote tool inputSchema is missing or invalid." };
  }
  const schemaObj = inputSchema as Record<string, unknown>;
  if (schemaObj.type !== "object") {
    return { ok: false, error: "Remote tool inputSchema must declare type 'object'." };
  }
  // Enforce fail-closed strictness: reject unexpected keys if schema doesn't declare additionalProperties: true.
  const normalizedSchema = schemaObj.additionalProperties === undefined
    ? { ...schemaObj, additionalProperties: false }
    : schemaObj;
  try {
    const validate = schemaValidator.getValidator<Record<string, unknown>>(normalizedSchema as Parameters<typeof schemaValidator.getValidator>[0]);
    const result = validate(toolArgs);
    if (!result.valid) {
      return { ok: false, error: result.errorMessage ?? "Arguments failed tool JSON Schema validation." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Remote tool JSON Schema could not be compiled safely." };
  }
}

const MAX_RESPONSE_BYTES = 131_072; // 128 KB cap
const REQUEST_TIMEOUT_MS = 8_000;

/**
 * Custom FetchLike transport backed by Node https.request with:
 * - Strict public HTTPS validation (no userinfo, custom ports, query/hash, private domains)
 * - Public IPv4 DNS resolution and socket pinning (defeats DNS rebinding)
 * - SNI & TLS certificate verification preserved
 * - Zero redirects (all 3xx rejected)
 * - Hard response byte cap and timeout
 */
export function createPinnedFetch(
  pinnedIp: string,
  allowedOrigin: string,
  bearerToken?: string,
  options?: { allowSafeQuery?: boolean },
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    let target: URL | null = null;
    if (options?.allowSafeQuery) {
      try {
        const candidate = new URL(rawUrl);
        if (candidate.protocol !== "https:" || candidate.username || candidate.password || candidate.hash || candidate.port) {
          throw new Error("unsafe");
        }
        const baseCheck = publicEndpoint(candidate.origin + candidate.pathname);
        if (baseCheck && candidate.origin === allowedOrigin) target = candidate;
      } catch {
        target = null;
      }
    } else {
      target = publicEndpoint(rawUrl);
    }
    if (!target || target.origin !== allowedOrigin) {
      throw new ApiError(400, "invalid_public_https_endpoint");
    }

    const method = (init?.method ?? "GET").toUpperCase();
    if (!["GET", "POST", "DELETE"].includes(method)) {
      throw new ApiError(400, "unsupported_http_method");
    }

    const headers: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((value, key) => {
        if (key.toLowerCase() !== "host" && key.toLowerCase() !== "authorization") {
          headers[key] = value;
        }
      });
    }
    if (bearerToken) headers["Authorization"] = `Bearer ${bearerToken}`;

    let bodyBuf: Buffer | undefined;
    if (init?.body !== undefined && init?.body !== null) {
      if (typeof init.body === "string") bodyBuf = Buffer.from(init.body, "utf8");
      else if (init.body instanceof Uint8Array) bodyBuf = Buffer.from(init.body);
      else throw new ApiError(400, "unsupported_request_body");
      if (bodyBuf.byteLength > 32_768) throw new ApiError(413, "request_too_large");
      headers["Content-Length"] = String(bodyBuf.byteLength);
    }

    return new Promise<Response>((resolve, reject) => {
      let settled = false;
      const done = (err: unknown, res?: Response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(res!);
      };

      const req = httpsRequest(
        target,
        {
          method,
          agent: false,
          family: 4,
          rejectUnauthorized: true,
          headers,
          lookup: (_host, _opts, cb) => cb(null, pinnedIp, 4),
        },
        res => {
          const status = res.statusCode ?? 502;
          if (status >= 300 && status < 400) {
            res.destroy();
            done(new ApiError(400, "redirects_blocked"));
            return;
          }
          let total = 0;
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            total += chunk.length;
            if (total > MAX_RESPONSE_BYTES) {
              res.destroy();
              done(new ApiError(502, "remote_response_too_large"));
            } else {
              chunks.push(chunk);
            }
          });
          res.on("error", err => done(err));
          res.on("end", () => {
            const responseHeaders = new Headers();
            for (const [k, v] of Object.entries(res.headers)) {
              if (Array.isArray(v)) v.forEach(item => responseHeaders.append(k, item));
              else if (typeof v === "string") responseHeaders.set(k, v);
            }
            const body = status === 204 ? null : Buffer.concat(chunks);
            done(null, new Response(body, { status, headers: responseHeaders }));
          });
        },
      );

      const timer = setTimeout(() => {
        req.destroy();
        done(new ApiError(504, "remote_timeout"));
      }, REQUEST_TIMEOUT_MS);

      req.on("error", err => done(err));
      if (init?.signal) {
        init.signal.addEventListener("abort", () => {
          req.destroy();
          done(new ApiError(504, "remote_aborted"));
        }, { once: true });
      }
      if (bodyBuf) req.write(bodyBuf);
      req.end();
    });
  };
}

export type McpDiscoveredMetadata = {
  serverName: string | null;
  serverVersion: string | null;
  capabilities: string[];
  tools: { name: string; description: string; readOnlyDeclared: boolean; hasRequiredArgs: boolean }[];
  resources: { uri: string; name: string; description: string }[];
  prompts: { name: string; description: string }[];
};

// Never trust a tool's self-declared readOnlyHint or description as security authorization.
// Always record annotations transparently and enforce explicit server-side permission checks.
export async function inspectMcpServer(
  endpointUrl: string,
  bearerToken?: string,
  options?: {
    resolver?: (host: string) => Promise<string[]>;
    fetchFactory?: (pinnedIp: string, origin: string, token?: string) => typeof fetch;
  },
): Promise<McpDiscoveredMetadata> {
  const url = publicEndpoint(endpointUrl);
  if (!url) throw new ApiError(400, "invalid_public_https_endpoint");
  const pinnedIp = await pinnedAddress(url, options?.resolver);
  const safeFetch = (options?.fetchFactory ?? createPinnedFetch)(pinnedIp, url.origin, bearerToken);

  const client = new Client({ name: "meshmind-client", version: "1.0.0" }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(url, {
    fetch: safeFetch,
    redirectPolicy: "same-origin",
    requestInit: { redirect: "error" },
  });

  try {
    await client.connect(transport);
    const caps = client.getServerCapabilities() ?? {};
    const serverInfo = client.getServerVersion();
    const capabilities = Object.keys(caps);

    let tools: McpDiscoveredMetadata["tools"] = [];
    if (caps.tools) {
      const listed = await client.listTools();
      tools = listed.tools.slice(0, 30).map(tool => ({
        name: tool.name.slice(0, 128),
        description: (tool.description ?? "").slice(0, 240),
        readOnlyDeclared: tool.annotations?.readOnlyHint === true,
        hasRequiredArgs: Array.isArray(tool.inputSchema?.required) && tool.inputSchema.required.length > 0,
      }));
    }

    let resources: McpDiscoveredMetadata["resources"] = [];
    if (caps.resources) {
      try {
        const resList = await client.listResources();
        resources = resList.resources.slice(0, 20).map(r => ({
          uri: r.uri.slice(0, 240),
          name: r.name.slice(0, 120),
          description: (r.description ?? "").slice(0, 200),
        }));
      } catch {
        resources = [];
      }
    }

    let prompts: McpDiscoveredMetadata["prompts"] = [];
    if (caps.prompts) {
      try {
        const promptList = await client.listPrompts();
        prompts = promptList.prompts.slice(0, 20).map(p => ({
          name: p.name.slice(0, 120),
          description: (p.description ?? "").slice(0, 200),
        }));
      } catch {
        prompts = [];
      }
    }

    return {
      serverName: serverInfo?.name ?? null,
      serverVersion: serverInfo?.version ?? null,
      capabilities,
      tools,
      resources,
      prompts,
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, "remote_invalid_response");
  } finally {
    await transport.close().catch(() => undefined);
  }
}

export async function callMcpReadTool(
  endpointUrl: string,
  toolName: string,
  toolArgs: Record<string, unknown>,
  bearerToken?: string,
  options?: {
    authorizedTools?: readonly string[];
    resolver?: (host: string) => Promise<string[]>;
    fetchFactory?: (pinnedIp: string, origin: string, token?: string) => typeof fetch;
  },
): Promise<{ text: string; structured?: unknown }> {
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(toolName)) {
    throw new ApiError(400, "invalid_tool_name");
  }
  // Explicit per-tool authorization is REQUIRED — never rely on readOnlyHint alone!
  if (!options?.authorizedTools?.includes(toolName)) {
    throw new ApiError(403, "tool_not_explicitly_authorized");
  }
  if (BLOCKED_TOOL_NAME_PATTERN.test(toolName)) {
    throw new ApiError(403, "tool_not_authorized_readonly");
  }
  const url = publicEndpoint(endpointUrl);
  if (!url) throw new ApiError(400, "invalid_public_https_endpoint");
  const pinnedIp = await pinnedAddress(url, options?.resolver);
  const safeFetch = (options?.fetchFactory ?? createPinnedFetch)(pinnedIp, url.origin, bearerToken);

  const client = new Client({ name: "meshmind-client", version: "1.0.0" }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(url, {
    fetch: safeFetch,
    redirectPolicy: "same-origin",
    requestInit: { redirect: "error" },
  });

  try {
    await client.connect(transport);
    const listed = await client.listTools();
    const match = listed.tools.find(t => t.name === toolName);
    if (!match) throw new ApiError(404, "tool_not_found");
    // readOnlyHint is an untrusted minimum hint — required IN ADDITION to explicit allowlist + name guard.
    if (match.annotations?.readOnlyHint !== true) {
      throw new ApiError(403, "tool_not_authorized_readonly");
    }
    const argCheck = validateRemoteToolArgs(match.inputSchema, toolArgs);
    if (!argCheck.ok) {
      throw new ApiError(400, "invalid_tool_arguments");
    }
    const result = await client.callTool({ name: toolName, arguments: toolArgs });
    if (result.isError) throw new ApiError(502, "remote_tool_error");
    const contentArr = Array.isArray(result.content) ? result.content : [];
    const textParts = contentArr
      .filter((c): c is { type: "text"; text: string } => c.type === "text" && typeof c.text === "string")
      .map(c => c.text)
      .join("\n")
      .slice(0, 24_000);
    return {
      text: textParts,
      ...(result.structuredContent !== undefined ? { structured: result.structuredContent } : {}),
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, "remote_invalid_response");
  } finally {
    await transport.close().catch(() => undefined);
  }
}

export async function readMcpResource(
  endpointUrl: string,
  uri: string,
  bearerToken?: string,
): Promise<{ text: string }> {
  const url = publicEndpoint(endpointUrl);
  if (!url) throw new ApiError(400, "invalid_public_https_endpoint");
  const pinnedIp = await pinnedAddress(url);
  const safeFetch = createPinnedFetch(pinnedIp, url.origin, bearerToken);

  const client = new Client({ name: "meshmind-client", version: "1.0.0" }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(url, {
    fetch: safeFetch,
    redirectPolicy: "same-origin",
    requestInit: { redirect: "error" },
  });

  try {
    await client.connect(transport);
    const result = await client.readResource({ uri });
    const text = result.contents
      .map(item => ("text" in item && typeof item.text === "string" ? item.text : ""))
      .filter(Boolean)
      .join("\n")
      .slice(0, 24_000);
    return { text };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, "remote_invalid_response");
  } finally {
    await transport.close().catch(() => undefined);
  }
}
