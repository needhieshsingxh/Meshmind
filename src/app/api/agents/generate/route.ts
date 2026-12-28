import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { generateAgentDraft } from "@/server/chat-engine";

export const runtime = "nodejs";

const schema = z.object({ prompt: z.string().trim().min(8).max(800) }).strict();

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const { id: sessionId } = await requireSession(request);
    const parsed = schema.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const result = await generateAgentDraft(sessionId, parsed.data.prompt);
    if (!result.ok) throw new ApiError(502, "agent_generation_failed");
    return json(result);
  } catch (error) {
    return apiFailure(error, "agent_generate");
  }
}
