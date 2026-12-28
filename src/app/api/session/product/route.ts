import type { NextRequest } from "next/server";
import { productAccountInput } from "@/domain/product";
import { productAccountSession } from "@/server/accounts";
import { currentSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { apiFailure,enforceOrigin,json,readJson,SESSION_COOKIE } from "@/server/http";
export const runtime="nodejs";
export async function POST(req:NextRequest){
  try{
    enforceOrigin(req);
    const parsed=productAccountInput.safeParse(await readJson(req));
    if(!parsed.success)throw new ApiError(400,"invalid_request");
    if(await currentSession(req))throw new ApiError(409,"end_session_first");
    const session=await productAccountSession(parsed.data);
    if(session.pending)return json({pending:true},202);
    const res=json({authenticated:true,kind:"product",expiresAt:session.expiresAt});
    res.cookies.set(SESSION_COOKIE,session.token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",expires:session.expiresAt});
    return res;
  }catch(error){return apiFailure(error,"product-auth");}
}
