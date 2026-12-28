import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/server/config";
import { apiFailure, enforceOrigin, json, readJson, SESSION_COOKIE } from "@/server/http";
import { accountsAvailable, productAccountsAvailable } from "@/server/accounts";
import { createGuest, currentSession } from "@/server/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const session = await currentSession(request);
    return json({ authenticated: !!session, expiresAt: session?.expiresAt ?? null, accountEnabled: accountsAvailable(), productEnabled: productAccountsAvailable(), kind:session?.account?.kind??(session?"demo":null), publicDemo:process.env.MESHMIND_PUBLIC_DEMO_ENABLED==="true", voiceEnabled:!!process.env.GROQ_API_KEY?.trim()&&process.env.GROQ_VOICE_ENABLED!=="false" });
  } catch (error) { return apiFailure(error); }
}
export async function POST(request: NextRequest) {
  try {
    enforceOrigin(request);
    const parsed = z.object({ accessCode: z.string().max(256) }).strict().safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const current = await currentSession(request);
    if (current) {if(current.account?.kind==="product")throw new ApiError(409,"end_session_first");return json({ authenticated: true, expiresAt: current.expiresAt });}
    const guest = await createGuest(parsed.data.accessCode);
    const response = json({ authenticated: true, expiresAt: guest.expiresAt }, 201);
    response.cookies.set(SESSION_COOKIE, guest.token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: guest.expiresAt });
    return response;
  } catch (error) { return apiFailure(error); }
}

