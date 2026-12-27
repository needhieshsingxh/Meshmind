import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFailure,enforceOrigin,json,readJson } from "@/server/http";
import { requireSession } from "@/server/sessions";
import { ApiError } from "@/server/config";
import { acknowledgeRun } from "@/server/runs";
export const runtime="nodejs";
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}) {
  try {
    enforceOrigin(request);
    const session=await requireSession(request);
    const id=z.uuid().safeParse((await context.params).id);
    const body=z.object({}).strict().safeParse(await readJson(request));
    if(!id.success||!body.success)throw new ApiError(400,"invalid_request");
    return json({run:await acknowledgeRun(session.id,id.data)});
  } catch(error){return apiFailure(error);}
}
