import type {NextRequest} from "next/server";
import {z} from "zod";
import {db} from "@/server/db";
import {ApiError} from "@/server/config";
import {apiFailure,enforceOrigin,json,readJson} from "@/server/http";
import {requireSession} from "@/server/sessions";
import {integrationStatus,remoteConnection} from "@/server/integrations";
export const runtime="nodejs";
export async function GET(req:NextRequest){
  try{const {id}=await requireSession(req);const events=await db().integrationEvent.findMany({where:{sessionId:id},orderBy:{createdAt:"desc"},take:20,select:{kind:true,outcome:true,createdAt:true}});return json({configured:integrationStatus(),events});}catch(error){return apiFailure(error);}
}
export async function POST(req:NextRequest){
  try{enforceOrigin(req);const {id}=await requireSession(req);const parsed=z.object({kind:z.enum(["api","mcp"]),consent:z.literal(true)}).strict().safeParse(await readJson(req));if(!parsed.success)throw new ApiError(400,"invalid_request");return json(await remoteConnection(id,parsed.data.kind));}catch(error){return apiFailure(error);}
}
