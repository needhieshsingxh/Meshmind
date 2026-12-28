export type AiProviderId = "groq" | "cerebras" | "gemini" | "openrouter" | "huggingface";
export type CredentialProviderId = AiProviderId | "tavily";

export type ProviderModelSpec = {
  id: string;
  label: string;
  freeTier: boolean;
  supportsTools: boolean;
  contextWindow: number;
};

export type ProviderSpec = {
  id: AiProviderId;
  name: string;
  baseUrl: string;
  envKey: string;
  defaultModel: string;
  models: ProviderModelSpec[];
  freeTierNote: string;
  docsUrl: string;
};

export const AI_PROVIDER_ORDER: readonly AiProviderId[] = [
  "groq",
  "cerebras",
  "gemini",
  "openrouter",
  "huggingface",
];

// Models verified directly against live provider /models endpoints (Dec 2026).
export const AI_PROVIDERS: Record<AiProviderId, ProviderSpec> = {
  groq: {
    id: "groq",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    envKey: "GROQ_API_KEY",
    defaultModel: "openai/gpt-oss-20b",
    freeTierNote: "Free developer tier with fast inference and rate limits.",
    docsUrl: "https://console.groq.com/keys",
    models: [
      { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B (fast)", freeTier: true, supportsTools: true, contextWindow: 131_072 },
      { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B (reasoning)", freeTier: true, supportsTools: true, contextWindow: 131_072 },
      { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B", freeTier: true, supportsTools: true, contextWindow: 131_072 },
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
      { id: "gpt-oss-120b", label: "GPT-OSS 120B (ultra-fast)", freeTier: true, supportsTools: true, contextWindow: 65_536 },
      { id: "qwen-3.8-27b", label: "Qwen 3.8 27B", freeTier: true, supportsTools: true, contextWindow: 65_536 },
      { id: "inkling-2-small", label: "Inkling 2 Small", freeTier: true, supportsTools: false, contextWindow: 32_768 },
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
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (fast)", freeTier: true, supportsTools: true, contextWindow: 1_000_000 },
      { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", freeTier: true, supportsTools: true, contextWindow: 1_000_000 },
      { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", freeTier: true, supportsTools: true, contextWindow: 1_000_000 },
    ],
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    envKey: "OPENROUTER_API_KEY",
    defaultModel: "liquid/lfm-3-1.7b:free",
    freeTierNote: "Free-Only Mode restricts OpenRouter strictly to ':free' models.",
    docsUrl: "https://openrouter.ai/keys",
    models: [
      { id: "liquid/lfm-3-1.7b:free", label: "LFM 3 1.7B (free)", freeTier: true, supportsTools: false, contextWindow: 32_768 },
      { id: "scaledown/toolcall:free", label: "Scaledown Toolcall (free)", freeTier: true, supportsTools: true, contextWindow: 32_768 },
      { id: "nvidia/nemotron-3.5-super-vl:free", label: "Nemotron 3.5 Super VL (free)", freeTier: true, supportsTools: true, contextWindow: 65_536 },
      { id: "z-ai/glm-5.3:free", label: "GLM 5.3 (free)", freeTier: true, supportsTools: true, contextWindow: 65_536 },
    ],
  },
  huggingface: {
    id: "huggingface",
    name: "Hugging Face",
    baseUrl: "https://router.huggingface.co/v1",
    envKey: "HUGGINGFACE_API_KEY",
    defaultModel: "Qwen/Qwen4-35B-A3B",
    freeTierNote: "Free monthly inference allowance only; HTTP 402 halts safely without charges.",
    docsUrl: "https://huggingface.co/settings/tokens",
    models: [
      { id: "Qwen/Qwen4-35B-A3B", label: "Qwen 4 35B-A3B", freeTier: true, supportsTools: true, contextWindow: 32_768 },
      { id: "deepseek-ai/DeepSeek-V4.1-Flash-1214", label: "DeepSeek V4.1 Flash", freeTier: true, supportsTools: false, contextWindow: 32_768 },
      { id: "zai-org/GLM-5.4", label: "GLM 5.4", freeTier: true, supportsTools: false, contextWindow: 32_768 },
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
  // Unknown OpenRouter models must carry :free suffix.
  if (provider === "openrouter") return modelId.endsWith(":free");
  return true;
}

export function isAiProviderId(value: string): value is AiProviderId {
  return (AI_PROVIDER_ORDER as readonly string[]).includes(value);
}

export function isCredentialProviderId(value: string): value is CredentialProviderId {
  return (ALL_CREDENTIAL_PROVIDERS as readonly string[]).includes(value);
}
