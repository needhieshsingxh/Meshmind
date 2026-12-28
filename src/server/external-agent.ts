import "server-only";
import { z } from "zod";
import { publicEndpoint } from "@/domain/customer-connectors";
import { pinnedAddress } from "./customer-connectors";
import { createPinnedFetch } from "./mcp-client";
import { ApiError } from "./config";
import { sanitizeText } from "@/domain/document-parser";

export const EXTERNAL_AGENT_PROTOCOL = "meshmind-agent/v1";

export const externalAgentResponseSchema = z.object({
  protocol: z.literal(EXTERNAL_AGENT_PROTOCOL).optional(),
  summary: z.string().min(1).max(2000),
  result: z.record(z.string(), z.unknown()).optional(),
  citations: z.array(z.object({
    source: z.string().max(160),
    quote: z.string().max(600),
  })).max(12).optional(),
});

export type ExternalAgentResponse = z.infer<typeof externalAgentResponseSchema>;

/**
 * Documented authenticated HTTPS delegation protocol for independently hosted agents.
 * - Public HTTPS only (no private IPs, redirects, or arbitrary ports)
 * - IPv4 DNS pinned via createPinnedFetch
 * - Optional Bearer auth token decrypted strictly server-side
 * - Never sends user secrets, private workspace files, or unrelated mission data
 */
export async function invokeExternalAgent(params: {
  endpoint: string;
  bearerToken?: string;
  envelope: Record<string, unknown>;
  task: { runId: string; role: string; objective: string; allowedCapabilities: readonly string[]; sanitizedInput?: string };
}): Promise<{ ok: true; response: ExternalAgentResponse } | { ok: false; error: string }> {
  const url = publicEndpoint(params.endpoint);
  if (!url) return { ok: false, error: "invalid_public_https_endpoint" };

  try {
    const pinnedIp = await pinnedAddress(url);
    const safeFetch = createPinnedFetch(pinnedIp, url.origin, params.bearerToken);
    const res = await safeFetch(url.href, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Meshmind-Protocol": EXTERNAL_AGENT_PROTOCOL,
      },
      body: JSON.stringify({
        protocol: EXTERNAL_AGENT_PROTOCOL,
        envelope: params.envelope,
        task: {
          runId: params.task.runId,
          role: params.task.role,
          objective: params.task.objective.slice(0, 1500),
          allowedCapabilities: params.task.allowedCapabilities,
          ...(params.task.sanitizedInput ? { sanitizedInput: sanitizeText(params.task.sanitizedInput, 12_000).text } : {}),
        },
      }),
    });
    if (!res.ok) return { ok: false, error: `external_agent_http_${res.status}` };
    const parsed = externalAgentResponseSchema.safeParse(await res.json());
    if (!parsed.success) return { ok: false, error: "external_agent_invalid_response" };
    return { ok: true, response: parsed.data };
  } catch (err) {
    return { ok: false, error: err instanceof ApiError ? err.code : "external_agent_unreachable" };
  }
}
