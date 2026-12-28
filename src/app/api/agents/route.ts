import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { createAgentInputSchema, createCustomAgent, listAgents, provisionOrbitAgent } from "@/server/runs";
import { ApiError } from "@/server/config";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { id } = await requireSession(request);
    return json({ agents: await listAgents(id) });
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
