import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireApiOrSession, requireSession } from "@/server/sessions";
import { createAgentInputSchema, createCustomAgent, listAgents, listNetworkAgents, provisionOrbitAgent } from "@/server/runs";
import { ensurePlatformAgents } from "@/server/platform-seed";
import { SUPPORTED_GROQ_MODELS } from "@/domain/groq-tools";
import { AI_PROVIDERS } from "@/domain/ai-providers";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { sessionId } = await requireApiOrSession(request, "agents:read");
    await ensurePlatformAgents(sessionId);
    const [agents, networkAgents] = await Promise.all([
      listAgents(sessionId),
      listNetworkAgents(sessionId),
    ]);
    return json({ agents, networkAgents, supportedModels: SUPPORTED_GROQ_MODELS, providers: AI_PROVIDERS });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id } = await requireSession(request);
    const raw = await readJson(request, 4096);
    if (z.object({ preset: z.literal("orbit") }).strict().safeParse(raw).success) {
      return json({ agents: await provisionOrbitAgent(id) }, 201);
    }
    const parsed = createAgentInputSchema.safeParse(raw);
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    return json({ agents: await createCustomAgent(id, parsed.data) }, 201);
  } catch (error) {
    return apiFailure(error);
  }
}
