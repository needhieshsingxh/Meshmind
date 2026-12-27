import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure,enforceOrigin,json,readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { setAgentEnabled } from "@/server/runs";
export const runtime="nodejs";
export async function PATCH(request:NextRequest,context:{params:Promise<{id:string}>}) {
  try{
    enforceOrigin(request);
    const session=await requireSession(request);
    const id=z.uuid().safeParse((await context.params).id);
    const body=z.object({enabled:z.boolean()}).strict().safeParse(await readJson(request));
    if(!id.success||!body.success)throw new ApiError(400,"invalid_request");
    return json({agents:await setAgentEnabled(session.id,id.data,body.data.enabled)});
  }catch(error){return apiFailure(error);}
}
