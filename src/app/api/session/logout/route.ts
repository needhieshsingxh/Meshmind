import { type NextRequest } from "next/server";
import { apiFailure, clearSessionCookie, enforceOrigin, json } from "@/server/http";
import { currentSession, revokeSession } from "@/server/sessions";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await currentSession(request);
    if (session) await revokeSession(session.id);
    const response = json({ authenticated: false });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return apiFailure(error);
  }
}
