import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { db } from "@/server/db";
import { ApiError } from "@/server/config";
import {
  deleteProviderCredential,
  getProviderHealthOverview,
  resolveCredential,
  saveProviderCredential,
  testProviderCredential,
} from "@/server/ai-router";
import { ALL_CREDENTIAL_PROVIDERS, AI_PROVIDER_ORDER, type CredentialProviderId } from "@/domain/ai-providers";

export const runtime = "nodejs";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    provider: z.enum(ALL_CREDENTIAL_PROVIDERS as unknown as [CredentialProviderId, ...CredentialProviderId[]]),
    apiKey: z.string().trim().min(10).max(300),
    selectedModel: z.string().trim().max(96).nullable().optional(),
  }).strict(),
  z.object({
    action: z.literal("test"),
    provider: z.enum(ALL_CREDENTIAL_PROVIDERS as unknown as [CredentialProviderId, ...CredentialProviderId[]]),
    apiKey: z.string().trim().min(10).max(300).optional(),
    selectedModel: z.string().trim().max(96).nullable().optional(),
  }).strict(),
  z.object({
    action: z.literal("delete"),
    provider: z.enum(ALL_CREDENTIAL_PROVIDERS as unknown as [CredentialProviderId, ...CredentialProviderId[]]),
  }).strict(),
  z.object({
    action: z.literal("preferences"),
    freeOnlyMode: z.boolean().optional(),
    preferredProvider: z.enum(["auto", ...AI_PROVIDER_ORDER] as [string, ...string[]]).optional(),
  }).strict(),
]);

export async function GET(request: NextRequest) {
  try {
    const { id: sessionId } = await requireSession(request);
    const [overview, account] = await Promise.all([
      getProviderHealthOverview(sessionId),
      db().demoAccount.findUnique({
        where: { sessionId },
        select: { freeOnlyMode: true, preferredProvider: true, stopAllAgents: true },
      }),
    ]);
    return json({
      ...overview,
      freeOnlyMode: account?.freeOnlyMode ?? overview.freeOnlyMode,
      preferredProvider: account?.preferredProvider ?? "auto",
      stopAllAgents: account?.stopAllAgents ?? false,
    });
  } catch (error) {
    return apiFailure(error, "providers_get");
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = actionSchema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");

    if (parsed.data.action === "save") {
      const saved = await saveProviderCredential(sessionId, parsed.data.provider, parsed.data.apiKey, parsed.data.selectedModel);
      return json({ saved });
    }
    if (parsed.data.action === "delete") {
      await deleteProviderCredential(sessionId, parsed.data.provider);
      return json({ ok: true });
    }
    if (parsed.data.action === "preferences") {
      const acc = await db().demoAccount.findUnique({ where: { sessionId }, select: { authUserId: true } });
      if (!acc) throw new ApiError(403, "account_required");
      await db().demoAccount.update({
        where: { sessionId },
        data: {
          ...(parsed.data.freeOnlyMode !== undefined ? { freeOnlyMode: parsed.data.freeOnlyMode } : {}),
          ...(parsed.data.preferredProvider !== undefined ? { preferredProvider: parsed.data.preferredProvider } : {}),
        },
      });
      return json({ ok: true });
    }

    // test
    const resolved = parsed.data.apiKey
      ? { apiKey: parsed.data.apiKey, accountId: null as string | null, model: parsed.data.selectedModel ?? null }
      : await resolveCredential(sessionId, parsed.data.provider);
    if (!resolved) {
      return json({ ok: false, status: 404, detail: "No credential configured for this provider." });
    }
    const result = await testProviderCredential(
      parsed.data.provider,
      resolved.apiKey,
      parsed.data.selectedModel ?? resolved.model,
      resolved.accountId,
    );
    await db().providerCredential.updateMany({
      where: { sessionId, provider: parsed.data.provider },
      data: { lastTestedAt: new Date(), lastStatus: result.ok ? "connected" : `http_${result.status || "err"}` },
    });
    return json(result);
  } catch (error) {
    return apiFailure(error, "providers_post");
  }
}
