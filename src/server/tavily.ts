import "server-only";
import { resolveCredential } from "./ai-router";
import { detectPromptInjection, sanitizeText } from "@/domain/document-parser";
import { db } from "./db";

export type TavilyResult = {
  title: string;
  url: string;
  content: string;
  score?: number;
  warnings: string[];
};

export type TavilySearchResponse =
  | {
      ok: true;
      query: string;
      answer: string | null;
      results: TavilyResult[];
      source: "user" | "platform";
    }
  | {
      ok: false;
      error: "tavily_not_configured" | "tavily_auth_failed" | "tavily_rate_limit" | "tavily_unavailable";
      message: string;
    };

/**
 * Real Tavily internet search client.
 * - Never fabricates search results or citations.
 * - Sanitizes untrusted webpage snippets and flags prompt-injection markers.
 * - Reports exact HTTP 401/429 blockers honestly so users can replace revoked keys.
 */
export async function searchTavily(
  sessionId: string | null,
  query: string,
  maxResults = 5,
): Promise<TavilySearchResponse> {
  const cred = await resolveCredential(sessionId, "tavily");
  if (!cred) {
    return {
      ok: false,
      error: "tavily_not_configured",
      message: "Live web research requires a valid Tavily API key. Add one under Settings → AI Providers (https://app.tavily.com/home).",
    };
  }
  const t0 = Date.now();
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: cred.apiKey,
        query: query.trim().slice(0, 400),
        search_depth: "basic",
        include_answer: true,
        max_results: Math.max(1, Math.min(8, maxResults)),
      }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });

    const durationMs = Date.now() - t0;
    try {
      await db().providerUsageEvent.create({
        data: {
          sessionId,
          provider: "tavily",
          model: "tavily-search",
          kind: "research",
          status: res.ok ? "ok" : res.status === 401 ? "auth_failed" : res.status === 429 ? "rate_limit" : "error",
          durationMs,
        },
      });
    } catch { /* non-fatal */ }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        error: "tavily_auth_failed",
        message: "Tavily rejected the configured API key (HTTP 401 Unauthorized). Generate or rotate a valid key at https://app.tavily.com/home and update Settings → AI Providers.",
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        error: "tavily_rate_limit",
        message: "Tavily rate limit or free monthly quota reached. Try again later or configure your own Tavily key.",
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        error: "tavily_unavailable",
        message: `Tavily search returned HTTP ${res.status}. Live results were not fabricated.`,
      };
    }

    const json = (await res.json()) as {
      answer?: string;
      results?: Array<{ title?: string; url?: string; content?: string; score?: number }>;
    };
    const results: TavilyResult[] = (json.results ?? [])
      .filter(r => typeof r.url === "string" && /^https?:\/\//.test(r.url))
      .slice(0, maxResults)
      .map(r => {
        const clean = sanitizeText(r.content ?? "", 1200).text;
        return {
          title: sanitizeText(r.title ?? r.url ?? "Source", 160).text,
          url: String(r.url),
          content: clean,
          score: typeof r.score === "number" ? Math.round(r.score * 100) / 100 : undefined,
          warnings: detectPromptInjection(clean),
        };
      });

    return {
      ok: true,
      query,
      answer: json.answer ? sanitizeText(json.answer, 1200).text : null,
      results,
      source: cred.source,
    };
  } catch {
    return {
      ok: false,
      error: "tavily_unavailable",
      message: "Tavily search timed out or could not be reached. No results were fabricated.",
    };
  }
}

export async function extractTavilyUrls(sessionId: string | null, urls: string[]) {
  const safeUrls = urls.filter(u => /^https:\/\//.test(u)).slice(0, 3);
  if (!safeUrls.length) return { ok: false as const, error: "no_valid_urls", results: [] };
  const cred = await resolveCredential(sessionId, "tavily");
  if (!cred) return { ok: false as const, error: "tavily_not_configured", results: [] };
  try {
    const res = await fetch("https://api.tavily.com/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: cred.apiKey, urls: safeUrls }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false as const, error: `http_${res.status}`, results: [] };
    const json = (await res.json()) as { results?: Array<{ url?: string; raw_content?: string }> };
    return {
      ok: true as const,
      results: (json.results ?? []).map(r => ({
        url: String(r.url ?? ""),
        content: sanitizeText(r.raw_content ?? "", 5000).text,
      })),
    };
  } catch {
    return { ok: false as const, error: "tavily_unreachable", results: [] };
  }
}
