import type { NextRequest } from "next/server";
import { requireSession,resetDemo } from "@/server/sessions";
import { apiFailure,enforceOrigin,json,SESSION_COOKIE } from "@/server/http";
export const runtime="nodejs";
export async function POST(req:NextRequest){
  try{
    enforceOrigin(req);const {id}=await requireSession(req);
    const session=await resetDemo(id);
    const response=json({authenticated:true,kind:"demo",expiresAt:session.expiresAt});
    response.cookies.set(SESSION_COOKIE,session.token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",expires:session.expiresAt});
    return response;
  }catch(error){return apiFailure(error);}
}
