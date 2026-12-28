import "server-only";
import { db } from "./db";
import { requireBackendConfig } from "./config";
import { decryptKey, encryptKey } from "@/domain/session-security";
import {
  AI_PROVIDERS,
  AI_PROVIDER_ORDER,
  isAiProviderId,
  isAllowedInFreeOnlyMode,
  resolveProviderBaseUrl,
  type AiProviderId,
  type CredentialProviderId,
} from "@/domain/ai-providers";
import { maskApiKey } from "@/domain/groq-tools";

export type ChatMessageParam = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type FallbackEvent = {
  from: AiProviderId;
  reason: string;
  status: number;
};

export type RouterCompletionResult =
  | {
      ok: true;
      text: string;
      provider: AiProviderId;
      model: string;
      source: "user" | "platform";
      durationMs: number;
      promptTokens: number;
      completionTokens: number;
      fallbacks: FallbackEvent[];
    }
  | {
      ok: false;
      error: "all_providers_failed" | "no_provider_configured" | "free_only_blocked";
      message: string;
      fallbacks: FallbackEvent[];
    };

function envKeyFor(provider: CredentialProviderId): { apiKey: string; accountId?: string } | null {
  if (provider === "tavily") {
    const k = process.env.TAVILY_API_KEY?.trim();
    return k ? { apiKey: k } : null;
  }
  const spec = AI_PROVIDERS[provider];
  const val = process.env[spec.envKey]?.trim();
  if (!val) return null;
  if (provider === "cloudflare") {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    if (!accountId) return null;
    return { apiKey: val, accountId };
  }
  return { apiKey: val };
}

export async function resolveCredential(
  sessionId: string | null,
  provider: CredentialProviderId,
): Promise<{ apiKey: string; accountId?: string | null; model: string | null; source: "user" | "platform" } | null> {
  if (sessionId) {
    try {
      const row = await db().providerCredential.findUnique({
        where: { sessionId_provider: { sessionId, provider } },
        select: { encryptedKey: true, selectedModel: true },
      });
      if (row) {
        const keySecret = requireBackendConfig().keySecret;
        const apiKey = decryptKey(row.encryptedKey, `cred:${sessionId}:${provider}`, keySecret);
        // Optional BYOK Cloudflare format: "<accountId>:<token>" or fall back to platform CLOUDFLARE_ACCOUNT_ID.
        if (provider === "cloudflare") {
          const split = apiKey.indexOf(":");
          if (split > 15 && /^[a-f0-9]+$/i.test(apiKey.slice(0, split))) {
            return {
              apiKey: apiKey.slice(split + 1),
              accountId: apiKey.slice(0, split),
              model: row.selectedModel,
              source: "user",
            };
          }
          return {
            apiKey,
            accountId: process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || null,
            model: row.selectedModel,
            source: "user",
          };
        }
        return { apiKey, model: row.selectedModel, source: "user" };
      }
      // Preserve legacy Groq UserProviderKey fallback cleanly!
      if (provider === "groq") {
        const legacy = await db().userProviderKey.findUnique({
          where: { sessionId },
          select: { encryptedKey: true, selectedModel: true },
        });
        if (legacy) {
          const keySecret = requireBackendConfig().keySecret;
          return {
            apiKey: decryptKey(legacy.encryptedKey, `provider:${sessionId}:groq`, keySecret),
            model: legacy.selectedModel,
            source: "user",
          };
        }
      }
    } catch {
      // Fall through to platform env key safely (never expose secret).
    }
  }
  const env = envKeyFor(provider);
  if (!env) return null;
  return {
    apiKey: env.apiKey,
    accountId: env.accountId ?? null,
    model: provider === "tavily" ? null : AI_PROVIDERS[provider].defaultModel,
    source: "platform",
  };
}

export async function saveProviderCredential(
  sessionId: string,
  provider: CredentialProviderId,
  apiKey: string,
  selectedModel?: string | null,
) {
  const cleanKey = apiKey.trim();
  if (cleanKey.length < 10 || cleanKey.length > 300) {
    throw new Error("invalid_api_key_length");
  }
  const keySecret = requireBackendConfig().keySecret;
  const encryptedKey = encryptKey(cleanKey, `cred:${sessionId}:${provider}`, keySecret);
  const maskedKey = maskApiKey(cleanKey);
  const row = await db().providerCredential.upsert({
    where: { sessionId_provider: { sessionId, provider } },
    create: {
      sessionId,
      provider,
      encryptedKey,
      maskedKey,
      selectedModel: selectedModel ?? (provider === "tavily" ? null : AI_PROVIDERS[provider].defaultModel),
      lastStatus: "saved",
    },
    update: {
      encryptedKey,
      maskedKey,
      ...(selectedModel !== undefined ? { selectedModel } : {}),
      lastStatus: "updated",
    },
    select: { provider: true, maskedKey: true, selectedModel: true, lastTestedAt: true, lastStatus: true, updatedAt: true },
  });
  return row;
}

export async function deleteProviderCredential(sessionId: string, provider: CredentialProviderId) {
  await db().providerCredential.deleteMany({ where: { sessionId, provider } });
  if (provider === "groq") {
    await db().userProviderKey.deleteMany({ where: { sessionId } });
  }
}

export async function testProviderCredential(
  provider: CredentialProviderId,
  apiKey: string,
  model?: string | null,
  accountId?: string | null,
): Promise<{ ok: boolean; status: number; model: string | null; detail: string }> {
  const t0 = Date.now();
  try {
    if (provider === "tavily") {
      const r = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key: apiKey, query: "meshmind health check", max_results: 1 }),
        signal: AbortSignal.timeout(10_000),
      });
      if (r.ok) return { ok: true, status: r.status, model: null, detail: `Connected (${Date.now() - t0}ms)` };
      return { ok: false, status: r.status, model: null, detail: r.status === 401 ? "Invalid or revoked Tavily API key" : `HTTP ${r.status}` };
    }
    let effectiveKey = apiKey;
    let effectiveAccountId = accountId ?? process.env.CLOUDFLARE_ACCOUNT_ID;
    if (provider === "cloudflare") {
      const split = apiKey.indexOf(":");
      if (split > 15 && /^[a-f0-9]+$/i.test(apiKey.slice(0, split))) {
        effectiveAccountId = apiKey.slice(0, split);
        effectiveKey = apiKey.slice(split + 1);
      }
    }
    const spec = AI_PROVIDERS[provider];
    const baseUrl = resolveProviderBaseUrl(provider, effectiveAccountId);
    if (!baseUrl) {
      return { ok: false, status: 400, model: null, detail: "CLOUDFLARE_ACCOUNT_ID is required for Cloudflare Workers AI." };
    }
    const targetModel = model || spec.defaultModel;
    const r = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${effectiveKey}`,
        ...(provider === "openrouter" ? { "HTTP-Referer": "https://meshmind-one.vercel.app", "X-Title": "Meshmind" } : {}),
      },
      body: JSON.stringify({
        model: targetModel,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_tokens: 120,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (r.ok) {
      return { ok: true, status: r.status, model: targetModel, detail: `Connected to ${targetModel} (${Date.now() - t0}ms)` };
    }
    const detail =
      r.status === 401 || r.status === 403 ? "Authentication rejected"
      : r.status === 402 ? "Free credits exhausted / payment required"
      : r.status === 429 ? "Rate limit reached"
      : `HTTP ${r.status}`;
    return { ok: false, status: r.status, model: targetModel, detail };
  } catch (err) {
    return { ok: false, status: 0, model: model ?? null, detail: err instanceof Error ? err.message.slice(0, 120) : "Unreachable" };
  }
}

async function recordUsage(params: {
  sessionId: string | null;
  provider: string;
  model: string;
  kind: string;
  status: string;
  promptTokens?: number;
  completionTokens?: number;
  durationMs: number;
  fallbackFrom?: string;
}) {
  try {
    await db().providerUsageEvent.create({
      data: {
        sessionId: params.sessionId,
        provider: params.provider,
        model: params.model,
        kind: params.kind,
        status: params.status,
        promptTokens: params.promptTokens ?? 0,
        completionTokens: params.completionTokens ?? 0,
        durationMs: params.durationMs,
        fallbackFrom: params.fallbackFrom ?? null,
      },
    });
  } catch {
    // Telemetry must never break a user completion.
  }
}

export async function chatWithFallback(params: {
  sessionId: string | null;
  messages: ChatMessageParam[];
  preferredProvider?: string | null;
  preferredModel?: string | null;
  requireTools?: boolean;
  freeOnlyMode?: boolean;
  maxTokens?: number;
  temperature?: number;
  kind?: "chat" | "tool" | "research" | "agent_gen";
  signal?: AbortSignal;
}): Promise<RouterCompletionResult> {
  const freeOnly = params.freeOnlyMode ?? (process.env.FREE_ONLY_MODE !== "false");
  const candidates: AiProviderId[] = [];
  if (params.preferredProvider && isAiProviderId(params.preferredProvider)) {
    candidates.push(params.preferredProvider);
  }
  for (const p of AI_PROVIDER_ORDER) {
    if (!candidates.includes(p)) candidates.push(p);
  }

  const fallbacks: FallbackEvent[] = [];
  let sawAnyConfigured = false;
  let lastFrom: AiProviderId | undefined;

  for (const provider of candidates) {
    if (params.signal?.aborted) break;
    const cred = await resolveCredential(params.sessionId, provider);
    if (!cred) continue;
    const baseUrl = resolveProviderBaseUrl(provider, cred.accountId);
    if (!baseUrl) {
      fallbacks.push({ from: provider, reason: "missing_account_id", status: 400 });
      continue;
    }
    sawAnyConfigured = true;

    const spec = AI_PROVIDERS[provider];
    const requestedModel =
      provider === params.preferredProvider && params.preferredModel
        ? params.preferredModel
        : cred.model || spec.defaultModel;
    if (provider === "openrouter" && !params.requireTools && requestedModel === "scaledown/toolcall:free") {
      fallbacks.push({ from: provider, reason: "toolcall_model_requires_tools", status: 400 });
      lastFrom = provider;
      continue;
    }
    let selectedModel = requestedModel;
    const knownReq = spec.models.find(m => m.id === requestedModel);
    if (params.requireTools && knownReq && !knownReq.supportsTools) {
      const toolModel = spec.models.find(m => m.supportsTools && (!freeOnly || m.freeTier));
      if (!toolModel) {
        fallbacks.push({ from: provider, reason: "tools_unsupported", status: 400 });
        lastFrom = provider;
        continue;
      }
      selectedModel = toolModel.id;
    }
    const model = freeOnly && !isAllowedInFreeOnlyMode(provider, selectedModel)
      ? spec.defaultModel
      : selectedModel;

    if (freeOnly && !isAllowedInFreeOnlyMode(provider, model)) {
      fallbacks.push({ from: provider, reason: "blocked_by_free_only_mode", status: 403 });
      lastFrom = provider;
      continue;
    }

    const t0 = Date.now();
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 18_000);
      const onParentAbort = () => controller.abort();
      params.signal?.addEventListener("abort", onParentAbort, { once: true });

      let res: Response;
      try {
        res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cred.apiKey}`,
            ...(provider === "openrouter" ? { "HTTP-Referer": "https://meshmind-one.vercel.app", "X-Title": "Meshmind" } : {}),
          },
          body: JSON.stringify({
            model,
            messages: params.messages,
            max_tokens: params.maxTokens ?? 1200,
            temperature: params.temperature ?? 0.3,
          }),
          signal: controller.signal,
          cache: "no-store",
        });
      } finally {
        clearTimeout(timeout);
        params.signal?.removeEventListener("abort", onParentAbort);
      }

      const durationMs = Date.now() - t0;
      if (!res.ok) {
        const statusTag =
          res.status === 429 ? "rate_limit"
          : res.status === 402 ? "payment_required"
          : res.status === 401 || res.status === 403 ? "auth_failed"
          : "error";
        await recordUsage({
          sessionId: params.sessionId,
          provider,
          model,
          kind: params.kind ?? "chat",
          status: statusTag,
          durationMs,
          fallbackFrom: lastFrom,
        });
        fallbacks.push({ from: provider, reason: `${statusTag} (HTTP ${res.status})`, status: res.status });
        lastFrom = provider;
        continue;
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const text = json.choices?.[0]?.message?.content?.trim() ?? "";
      if (!text) {
        await recordUsage({
          sessionId: params.sessionId,
          provider,
          model,
          kind: params.kind ?? "chat",
          status: "empty_output",
          durationMs,
          fallbackFrom: lastFrom,
        });
        fallbacks.push({ from: provider, reason: "empty_output", status: 200 });
        lastFrom = provider;
        continue;
      }

      await recordUsage({
        sessionId: params.sessionId,
        provider,
        model,
        kind: lastFrom ? "fallback" : (params.kind ?? "chat"),
        status: "ok",
        promptTokens: json.usage?.prompt_tokens ?? 0,
        completionTokens: json.usage?.completion_tokens ?? 0,
        durationMs,
        fallbackFrom: lastFrom,
      });

      return {
        ok: true,
        text,
        provider,
        model,
        source: cred.source,
        durationMs,
        promptTokens: json.usage?.prompt_tokens ?? 0,
        completionTokens: json.usage?.completion_tokens ?? 0,
        fallbacks,
      };
    } catch (err) {
      const durationMs = Date.now() - t0;
      const isTimeout = err instanceof Error && err.name === "AbortError";
      await recordUsage({
        sessionId: params.sessionId,
        provider,
        model,
        kind: params.kind ?? "chat",
        status: isTimeout ? "timeout" : "error",
        durationMs,
        fallbackFrom: lastFrom,
      });
      fallbacks.push({ from: provider, reason: isTimeout ? "timeout" : "network_error", status: 0 });
      lastFrom = provider;
    }
  }

  if (!sawAnyConfigured) {
    return {
      ok: false,
      error: "no_provider_configured",
      message: "No AI provider credentials are configured. Add a free API key in Settings → AI Providers.",
      fallbacks,
    };
  }
  return {
    ok: false,
    error: "all_providers_failed",
    message: "All eligible free AI providers are temporarily unavailable or rate-limited. Your conversation state is saved — retry in a moment.",
    fallbacks,
  };
}

export async function getProviderHealthOverview(sessionId: string) {
  const since = new Date(Date.now() - 86_400_000 * 7);
  const [userCreds, events] = await Promise.all([
    db().providerCredential.findMany({
      where: { sessionId },
      select: { provider: true, maskedKey: true, selectedModel: true, lastTestedAt: true, lastStatus: true },
    }),
    db().providerUsageEvent.findMany({
      where: { sessionId, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  ]);

  const providers = [...AI_PROVIDER_ORDER, "tavily" as const].map(id => {
    const userRow = userCreds.find(c => c.provider === id);
    const hasPlatform = !!envKeyFor(id);
    const stats = events.filter(e => e.provider === id);
    const okCount = stats.filter(e => e.status === "ok").length;
    const rateLimits = stats.filter(e => e.status === "rate_limit").length;
    const errors = stats.filter(e => ["error", "timeout", "payment_required", "auth_failed"].includes(e.status)).length;
    const fallbacks = stats.filter(e => !!e.fallbackFrom).length;
    const tokens = stats.reduce((s, e) => s + e.promptTokens + e.completionTokens, 0);
    const last = stats[0];
    return {
      id,
      name: id === "tavily" ? "Tavily Research" : AI_PROVIDERS[id].name,
      configured: Boolean(userRow || hasPlatform),
      source: userRow ? "user" : hasPlatform ? "platform" : "none",
      maskedKey: userRow?.maskedKey ?? null,
      defaultModel: id === "tavily" ? null : (userRow?.selectedModel || AI_PROVIDERS[id].defaultModel),
      models: id === "tavily" ? [] : AI_PROVIDERS[id].models,
      freeTierNote: id === "tavily" ? "Live web search & extraction (free developer quota)." : AI_PROVIDERS[id].freeTierNote,
      docsUrl: id === "tavily" ? "https://app.tavily.com/home" : AI_PROVIDERS[id].docsUrl,
      lastStatus: userRow?.lastStatus ?? last?.status ?? (userRow || hasPlatform ? "configured" : "missing"),
      lastTestedAt: userRow?.lastTestedAt?.toISOString() ?? null,
      requests7d: stats.length,
      ok7d: okCount,
      rateLimits7d: rateLimits,
      errors7d: errors,
      fallbacks7d: fallbacks,
      tokens7d: tokens,
    };
  });

  return { providers, freeOnlyMode: process.env.FREE_ONLY_MODE !== "false", recentEvents: events.slice(0, 25) };
}
