import type { NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json, readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import {
  connectorOAuthStatus,
  createConnection,
  createConnectionSchema,
  getConnectorCatalog,
  listConnectionActivity,
  listConnections,
} from "@/server/connections";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    const [connections, activity] = await Promise.all([
      listConnections(session.id),
      listConnectionActivity(session.id),
    ]);
    return json({
      connections,
      activity,
      oauth: connectorOAuthStatus(),
      catalog: getConnectorCatalog(),
    });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await requireSession(request);
    const parsed = createConnectionSchema.safeParse(await readJson(request, 8192));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const connection = await createConnection(session.id, parsed.data);
    return json({ connection }, 201);
  } catch (error) {
    return apiFailure(error, "create_connection");
  }
}
