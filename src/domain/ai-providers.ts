export type AiProviderId =
  | "groq"
  | "cerebras"
  | "gemini"
  | "openrouter"
  | "nvidia"
  | "cloudflare";

export type CredentialProviderId = AiProviderId | "tavily";

export type ProviderModelSpec = {
  id: string;
  label: string;
  freeTier: boolean;
  supportsTools: boolean;
  supportsStructuredOutput: boolean;
  contextWindow: number;
};

export type ProviderSpec = {
  id: AiProviderId;
  name: string;
  baseUrl: string;
  envKey: string;
  secondaryEnvKey?: string;
  defaultModel: string;
  models: ProviderModelSpec[];
  freeTierNote: string;
  docsUrl: string;
};

export const AI_PROVIDER_ORDER: readonly AiProviderId[] = [
  "groq",
  "cerebras",
  "gemini",
  "nvidia",
  "cloudflare",
  "openrouter",
];

// Models verified directly against live provider endpoints (Dec 2026).
export const AI_PROVIDERS: Record<AiProviderId, ProviderSpec> = {
  groq: {
    id: "groq",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    envKey: "GROQ_API_KEY",
    defaultModel: "openai/gpt-oss-20b",
    freeTierNote: "Free developer tier with fast inference and rate limits. Also powers Whisper voice transcription.",
    docsUrl: "https://console.groq.com/keys",
    models: [
      { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B (fast)", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 131_072 },
      { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B (reasoning)", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 131_072 },
      { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 131_072 },
    ],
  },
  cerebras: {
    id: "cerebras",
    name: "Cerebras",
    baseUrl: "https://api.cerebras.ai/v1",
    envKey: "CEREBRAS_API_KEY",
    defaultModel: "gpt-oss-120b",
    freeTierNote: "Promotional / free tier limits apply; monitor usage carefully.",
    docsUrl: "https://cloud.cerebras.ai/",
    models: [
      { id: "gpt-oss-120b", label: "GPT-OSS 120B (ultra-fast)", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 65_536 },
      { id: "qwen-3.8-27b", label: "Qwen 3.8 27B", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 65_536 },
      { id: "inkling-2-small", label: "Inkling 2 Small", freeTier: true, supportsTools: false, supportsStructuredOutput: false, contextWindow: 32_768 },
    ],
  },
  gemini: {
    id: "gemini",
    name: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    envKey: "GEMINI_API_KEY",
    defaultModel: "gemini-3.5-flash-lite",
    freeTierNote: "Google AI Studio free tier (rate-limited).",
    docsUrl: "https://aistudio.google.com/app/apikey",
    models: [
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (fast)", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 1_000_000 },
      { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 1_000_000 },
      { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 1_000_000 },
    ],
  },
  nvidia: {
    id: "nvidia",
    name: "NVIDIA NIM",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    envKey: "NVIDIA_API_KEY",
    defaultModel: "nvidia/nemotron-3.5-lightning-30b-a3b",
    freeTierNote: "NVIDIA Build free developer credits/rate limits apply; tool calling verified on Nemotron 3.5 Lightning.",
    docsUrl: "https://build.nvidia.com/",
    models: [
      { id: "nvidia/nemotron-3.5-lightning-30b-a3b", label: "Nemotron 3.5 Lightning 30B (verified)", freeTier: true, supportsTools: true, supportsStructuredOutput: false, contextWindow: 131_072 },
      { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", label: "Nemotron 3.5 Super VL 120B", freeTier: true, supportsTools: false, supportsStructuredOutput: false, contextWindow: 131_072 },
      { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", label: "Nemotron 3 Nano Omni 30B Reasoning", freeTier: true, supportsTools: false, supportsStructuredOutput: false, contextWindow: 65_536 },
    ],
  },
  cloudflare: {
    id: "cloudflare",
    name: "Cloudflare Workers AI",
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1",
    envKey: "CLOUDFLARE_API_TOKEN",
    secondaryEnvKey: "CLOUDFLARE_ACCOUNT_ID",
    defaultModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    freeTierNote: "Daily free neuron allowance via Workers AI OpenAI-compatible API; stays within free quota.",
    docsUrl: "https://developers.cloudflare.com/workers-ai/",
    models: [
      { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B Instruct FP8 Fast", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 24_000 },
      { id: "@cf/meta/llama-3.1-8b-instruct", label: "Llama 3.1 8B Instruct (fast)", freeTier: true, supportsTools: false, supportsStructuredOutput: false, contextWindow: 16_000 },
      { id: "@cf/meta/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout 17B", freeTier: true, supportsTools: true, supportsStructuredOutput: false, contextWindow: 32_768 },
    ],
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    envKey: "OPENROUTER_API_KEY",
    defaultModel: "nvidia/nemotron-3.5-super-vl:free",
    freeTierNote: "Free-Only Mode restricts OpenRouter strictly to ':free' models. Verified live on Nemotron 3.5 Super VL and Flint v1.1.",
    docsUrl: "https://openrouter.ai/keys",
    models: [
      { id: "nvidia/nemotron-3.5-super-vl:free", label: "Nemotron 3.5 Super VL (free, verified)", freeTier: true, supportsTools: false, supportsStructuredOutput: false, contextWindow: 65_536 },
      { id: "recursive/flint-v1.1:free", label: "Flint v1.1 (free, verified)", freeTier: true, supportsTools: false, supportsStructuredOutput: false, contextWindow: 65_536 },
      { id: "z-ai/glm-5.3:free", label: "GLM 5.3 (free)", freeTier: true, supportsTools: true, supportsStructuredOutput: false, contextWindow: 65_536 },
      { id: "scaledown/toolcall:free", label: "Scaledown Toolcall (free, tools only)", freeTier: true, supportsTools: true, supportsStructuredOutput: true, contextWindow: 32_768 },
    ],
  },
};

export const ALL_CREDENTIAL_PROVIDERS: readonly CredentialProviderId[] = [
  ...AI_PROVIDER_ORDER,
  "tavily",
];

export function isAllowedInFreeOnlyMode(provider: AiProviderId, modelId: string): boolean {
  if (provider === "openrouter" && !modelId.endsWith(":free")) return false;
  const spec = AI_PROVIDERS[provider];
  const known = spec.models.find(m => m.id === modelId);
  if (known) return known.freeTier;
  if (provider === "openrouter") return modelId.endsWith(":free");
  return true;
}

export function isAiProviderId(value: string): value is AiProviderId {
  return (AI_PROVIDER_ORDER as readonly string[]).includes(value);
}

export function isCredentialProviderId(value: string): value is CredentialProviderId {
  return (ALL_CREDENTIAL_PROVIDERS as readonly string[]).includes(value);
}

export function resolveProviderBaseUrl(provider: AiProviderId, accountId?: string | null): string | null {
  const spec = AI_PROVIDERS[provider];
  if (provider === "cloudflare") {
    const acct = accountId?.trim();
    if (!acct || !/^[a-f0-9]{16,64}$/i.test(acct)) return null;
    return spec.baseUrl.replace("{ACCOUNT_ID}", acct);
  }
  return spec.baseUrl;
}
