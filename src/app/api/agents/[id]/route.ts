import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { updateAgentInputSchema, updateCustomAgent } from "@/server/runs";

export const runtime = "nodejs";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const id = z.uuid().safeParse((await context.params).id);
    const body = updateAgentInputSchema.safeParse(await readJson(request, 4096));
    if (!id.success || !body.success) throw new ApiError(400, "invalid_request");
    return json({ agents: await updateCustomAgent(session.id, id.data, body.data) });
  } catch (error) {
    return apiFailure(error);
  }
}
