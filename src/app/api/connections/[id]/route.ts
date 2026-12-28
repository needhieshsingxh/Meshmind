import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { deleteConnection, testSavedConnection, updateConnection, updateConnectionSchema } from "@/server/connections";

export const runtime = "nodejs";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const id = z.uuid().safeParse((await context.params).id);
    const body = updateConnectionSchema.safeParse(await readJson(request, 4096));
    if (!id.success || !body.success) throw new ApiError(400, "invalid_request");
    return json({ connection: await updateConnection(session.id, id.data, body.data) });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const id = z.uuid().safeParse((await context.params).id);
    const body = z.object({ action: z.literal("test"), consent: z.literal(true) }).strict().safeParse(await readJson(request));
    if (!id.success || !body.success) throw new ApiError(400, "invalid_request");
    return json(await testSavedConnection(session.id, id.data));
  } catch (error) {
    return apiFailure(error, "test_connection");
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const id = z.uuid().safeParse((await context.params).id);
    if (!id.success) throw new ApiError(400, "invalid_request");
    await deleteConnection(session.id, id.data);
    return json({ ok: true });
  } catch (error) {
    return apiFailure(error);
  }
}
