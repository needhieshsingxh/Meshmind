import "server-only";
import { db } from "./db";
import { ApiError, requireBackendConfig } from "./config";
import { encryptKey, decryptKey } from "@/domain/session-security";
import {
  SUPPORTED_GROQ_MODELS,
  isSupportedGroqModel,
  maskApiKey,
  testGroqConnection,
  type SupportedGroqModel,
} from "@/domain/groq-tools";

function serverDefaultGroq(): { apiKey: string; model: SupportedGroqModel } | null {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key || process.env.GROQ_LIVE_ENABLED !== "true") return null;
  const rawModel = process.env.GROQ_MODEL?.trim() ?? SUPPORTED_GROQ_MODELS[0].id;
  const model = isSupportedGroqModel(rawModel) ? rawModel : SUPPORTED_GROQ_MODELS[0].id;
  return { apiKey: key, model };
}

export async function getProviderKeyStatus(sessionId: string) {
  const saved = await db().userProviderKey.findUnique({
    where: { sessionId },
    select: {
      provider: true,
      maskedKey: true,
      selectedModel: true,
      lastTestedAt: true,
      lastStatus: true,
      updatedAt: true,
    },
  });
  const server = serverDefaultGroq();
  if (saved) {
    return {
      configured: true,
      source: "account" as const,
      maskedKey: saved.maskedKey,
      selectedModel: isSupportedGroqModel(saved.selectedModel) ? saved.selectedModel : SUPPORTED_GROQ_MODELS[0].id,
      lastTestedAt: saved.lastTestedAt?.toISOString() ?? null,
      lastStatus: saved.lastStatus,
      updatedAt: saved.updatedAt.toISOString(),
      supportedModels: SUPPORTED_GROQ_MODELS,
      serverFallbackAvailable: !!server,
    };
  }
  return {
    configured: !!server,
    source: server ? ("server" as const) : ("none" as const),
    maskedKey: server ? "Server-configured" : null,
    selectedModel: server?.model ?? SUPPORTED_GROQ_MODELS[0].id,
    lastTestedAt: null,
    lastStatus: server ? "enabled_by_owner" : null,
    updatedAt: null,
    supportedModels: SUPPORTED_GROQ_MODELS,
    serverFallbackAvailable: !!server,
  };
}

import type { Prisma } from "../generated/prisma/client";

export async function resolveEffectiveGroq(
  sessionId: string,
  client: Pick<Prisma.TransactionClient, "userProviderKey"> = db(),
): Promise<{ apiKey: string; model: SupportedGroqModel; source: "account" | "server" } | null> {
  const saved = await client.userProviderKey.findUnique({
    where: { sessionId },
    select: { encryptedKey: true, selectedModel: true },
  });
  if (saved) {
    const apiKey = decryptKey(saved.encryptedKey, `provider:${sessionId}:groq`, requireBackendConfig().keySecret);
    const model = isSupportedGroqModel(saved.selectedModel) ? saved.selectedModel : SUPPORTED_GROQ_MODELS[0].id;
    return { apiKey, model, source: "account" };
  }
  const server = serverDefaultGroq();
  return server ? { ...server, source: "server" } : null;
}

export async function saveProviderKey(sessionId: string, apiKey: string, model: string) {
  const trimmed = apiKey.trim();
  if (trimmed.length < 16 || trimmed.length > 256 || !/^[\x21-\x7e]+$/.test(trimmed)) {
    throw new ApiError(400, "invalid_api_key");
  }
  if (!isSupportedGroqModel(model)) {
    throw new ApiError(400, "unsupported_model");
  }
  const encryptedKey = encryptKey(trimmed, `provider:${sessionId}:groq`, requireBackendConfig().keySecret);
  const maskedKey = maskApiKey(trimmed);

  await db().userProviderKey.upsert({
    where: { sessionId },
    create: { sessionId, provider: "groq", encryptedKey, maskedKey, selectedModel: model, lastStatus: "saved" },
    update: { encryptedKey, maskedKey, selectedModel: model, lastStatus: "saved", lastTestedAt: null },
  });
  return getProviderKeyStatus(sessionId);
}

export async function updateProviderModel(sessionId: string, model: string) {
  if (!isSupportedGroqModel(model)) throw new ApiError(400, "unsupported_model");
  const existing = await db().userProviderKey.findUnique({ where: { sessionId }, select: { sessionId: true } });
  if (!existing) throw new ApiError(404, "no_saved_key");
  await db().userProviderKey.update({ where: { sessionId }, data: { selectedModel: model } });
  return getProviderKeyStatus(sessionId);
}

export async function deleteProviderKey(sessionId: string) {
  await db().userProviderKey.deleteMany({ where: { sessionId } });
  return getProviderKeyStatus(sessionId);
}

export async function testAccountProviderKey(sessionId: string) {
  const resolved = await resolveEffectiveGroq(sessionId);
  if (!resolved) throw new ApiError(404, "no_groq_key_configured");
  const result = await testGroqConnection(resolved.apiKey, resolved.model);
  if (resolved.source === "account") {
    await db().userProviderKey.update({
      where: { sessionId },
      data: {
        lastTestedAt: new Date(),
        lastStatus: result.ok ? `ok (${result.latencyMs}ms)` : result.reason,
      },
    });
  }
  return {
    ok: result.ok,
    model: resolved.model,
    source: resolved.source,
    ...(result.ok ? { latencyMs: result.latencyMs } : { reason: result.reason }),
  };
}
