import type {NextRequest} from "next/server";
import {connectorInput} from "@/domain/customer-connectors";
import {customerConnection} from "@/server/customer-connectors";
import {enforceOrigin,readJson,apiFailure,json} from "@/server/http";
import {requireSession} from "@/server/sessions";
import {ApiError} from "@/server/config";
export const runtime="nodejs";
export async function POST(req:NextRequest){
  try{
    enforceOrigin(req);const session=await requireSession(req);
    if(session.account?.kind!=="product")throw new ApiError(403,"customer_account_required");
    const input=connectorInput.safeParse(await readJson(req,4096));
    if(!input.success)throw new ApiError(400,"invalid_request");
    return json(await customerConnection(session.id,input.data));
  }catch(error){return apiFailure(error);}
}
