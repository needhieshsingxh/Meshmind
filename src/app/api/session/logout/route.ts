import { type NextRequest } from "next/server";
import { apiFailure, enforceOrigin, json, SESSION_COOKIE } from "@/server/http";
import { currentSession, revokeSession } from "@/server/sessions";

export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const session = await currentSession(request);
    if (session) await revokeSession(session.id);
    const response = json({ authenticated: false });
    response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
    return response;
  } catch (error) { return apiFailure(error); }
}
