import { describe, expect, it, vi, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
import { PLATFORM_AGENTS } from "@/domain/platform-agents";
import { AI_PROVIDERS, AI_PROVIDER_ORDER, isAllowedInFreeOnlyMode, resolveProviderBaseUrl } from "@/domain/ai-providers";
import { chatWithFallback } from "@/server/ai-router";
import { resolveEffectiveToolContext } from "@/server/chat-engine";
import { searchTavily } from "@/server/tavily";
import { readFileSync } from "node:fs";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("Meshmind 2.0 platform & multi-provider resilience", () => {
  it("defines 12 unique executable platform-owned specialist agents", () => {
    expect(PLATFORM_AGENTS.length).toBe(12);
    const slugs = new Set(PLATFORM_AGENTS.map(a => a.slug));
    expect(slugs.size).toBe(12);
    for (const required of ["atlas", "scout", "forge", "nova", "kepler", "scribe", "pixel", "echo", "nexus", "logic", "sentinel", "veritas"]) {
      expect(slugs.has(required)).toBe(true);
    }
    for (const agent of PLATFORM_AGENTS) {
      expect(agent.capabilities.length).toBeGreaterThanOrEqual(1);
      expect(agent.permissions.length).toBeGreaterThanOrEqual(1);
      expect(agent.instructions.length).toBeGreaterThan(20);
      expect(AI_PROVIDERS[agent.preferredProvider]).toBeDefined();
    }
  });

  it("completely removes Hugging Face and includes NVIDIA NIM and Cloudflare Workers AI", () => {
    expect(AI_PROVIDER_ORDER).not.toContain("huggingface");
    expect(AI_PROVIDER_ORDER).toContain("nvidia");
    expect(AI_PROVIDER_ORDER).toContain("cloudflare");
    expect(resolveProviderBaseUrl("cloudflare", "0123456789abcdef0123456789abcdef")).toBe(
      "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1",
    );
    expect(resolveProviderBaseUrl("cloudflare", "bad-id!")).toBeNull();
  });

  it("enforces Free-Only Mode by blocking non-:free OpenRouter models", () => {
    expect(isAllowedInFreeOnlyMode("openrouter", "openai/gpt-4o")).toBe(false);
    expect(isAllowedInFreeOnlyMode("openrouter", "nvidia/nemotron-3.5-super-vl:free")).toBe(true);
    expect(isAllowedInFreeOnlyMode("openrouter", "recursive/flint-v1.1:free")).toBe(true);
    expect(AI_PROVIDERS.openrouter.defaultModel).toBe("nvidia/nemotron-3.5-super-vl:free");
    expect(isAllowedInFreeOnlyMode("groq", "openai/gpt-oss-20b")).toBe(true);
    expect(isAllowedInFreeOnlyMode("cerebras", "gpt-oss-120b")).toBe(true);
    expect(isAllowedInFreeOnlyMode("gemini", "gemini-3.5-flash-lite")).toBe(true);
    expect(isAllowedInFreeOnlyMode("nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b")).toBe(true);
    expect(isAllowedInFreeOnlyMode("cloudflare", "@cf/meta/llama-3.3-70b-instruct-fp8-fast")).toBe(true);
  });

  it("automatically falls back from rate-limited Groq (429) to NVIDIA NIM (200)", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq-key-123456");
    vi.stubEnv("CEREBRAS_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("NVIDIA_API_KEY", "nvapi-test-only-123456");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    vi.stubEnv("OPENROUTER_API_KEY", "");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("api.groq.com")) {
        return new Response(JSON.stringify({ error: { message: "rate_limit" } }), { status: 429 });
      }
      if (url.includes("integrate.api.nvidia.com")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "NVIDIA fallback succeeded cleanly." } }],
            usage: { prompt_tokens: 14, completion_tokens: 6 },
          }),
          { status: 200 },
        );
      }
      return new Response("unexpected", { status: 500 });
    });

    const res = await chatWithFallback({
      sessionId: null,
      preferredProvider: "groq",
      freeOnlyMode: true,
      messages: [{ role: "user", content: "Hello" }],
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.provider).toBe("nvidia");
    expect(res.text).toBe("NVIDIA fallback succeeded cleanly.");
    expect(res.fallbacks.length).toBe(1);
    expect(res.fallbacks[0].from).toBe("groq");
    expect(res.fallbacks[0].status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("routes Cloudflare Workers AI using account ID and token", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("CEREBRAS_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("NVIDIA_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "cf-test-token-123456");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "0123456789abcdef0123456789abcdef");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: "Cloudflare OK" } }] }), { status: 200 }),
    );
    const res = await chatWithFallback({
      sessionId: null,
      preferredProvider: "cloudflare",
      freeOnlyMode: true,
      messages: [{ role: "user", content: "Ping" }],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.provider).toBe("cloudflare");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions");
  });

  it("returns honest auth failure on Tavily HTTP 401 without fabricating citations", async () => {
    vi.stubEnv("TAVILY_API_KEY", "tvly-invalid-key-123456");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: { error: "Unauthorized" } }), { status: 401 }),
    );
    const res = await searchTavily(null, "Indian legal tech market 2026");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe("tavily_auth_failed");
      expect(res.message).toContain("app.tavily.com");
    }
  });

  it("recovers connector intent and original objective on follow-up 'retry' turns", () => {
    const retryCtx = resolveEffectiveToolContext("retry", [
      "check my google drive and summarize the Q3 roadmap",
      "hello",
    ]);
    expect(retryCtx.recoveredFromHistory).toBe(true);
    expect(retryCtx.requestedProviders).toContain("google_drive");
    expect(retryCtx.effectiveQuery).toBe("check my google drive and summarize the Q3 roadmap");

    const followUp = resolveEffectiveToolContext("summarize those files", [
      "find my notes in Notion",
    ]);
    expect(followUp.recoveredFromHistory).toBe(true);
    expect(followUp.requestedProviders).toContain("notion");

    const fresh = resolveEffectiveToolContext("read my GitHub README", [
      "check my google drive",
    ]);
    expect(fresh.recoveredFromHistory).toBe(false);
    expect(fresh.requestedProviders).toEqual(["github"]);
  });

  it("skips OpenRouter toolcall-only model when tools are not requested", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("CEREBRAS_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("NVIDIA_API_KEY", "");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    vi.stubEnv("OPENROUTER_API_KEY", "sk-or-test-123456");

    const fetchMock = vi.spyOn(globalThis, "fetch");
    const res = await chatWithFallback({
      sessionId: null,
      preferredProvider: "openrouter",
      preferredModel: "scaledown/toolcall:free",
      requireTools: false,
      freeOnlyMode: true,
      messages: [{ role: "user", content: "Say hi" }],
    });
    expect(res.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.fallbacks[0]?.reason).toBe("toolcall_model_requires_tools");
  });

  it("keeps ConnectionsManager callback stable and renders connected apps before catalog", () => {
    const ws = readFileSync("src/components/workspace.tsx", "utf8");
    expect(ws).not.toContain("onChanged={items => setConnections(items)}");
    expect(ws).toContain("onChanged={handleConnectionsChanged}");
    expect(ws).not.toContain("r.ok ? r.json() : { connections: [] }");

    const cm = readFileSync("src/components/connections-manager.tsx", "utf8");
    expect(cm).toContain("onChangedRef.current");
    const connPos = cm.indexOf("Your connected applications");
    const catPos = cm.indexOf("Available connectors");
    expect(connPos).toBeGreaterThan(-1);
    expect(catPos).toBeGreaterThan(connPos);

    const postsRoute = readFileSync("src/app/api/social/posts/route.ts", "utf8");
    expect(postsRoute).toContain("ensurePlatformAnnouncements");
    expect(postsRoute).toContain('t.toLowerCase() !== "official"');
  });
});
