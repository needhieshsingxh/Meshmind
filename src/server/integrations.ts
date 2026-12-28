import "server-only";
import {randomUUID} from "node:crypto";
import {endpointSettings,MCP_VERSION,mcpRequest,mcpToolList} from "@/domain/integrations";
import {validateDataset} from "@/domain/attendance";
import {inspection} from "@/domain/customer-tools";
import {db} from "./db";
import {ApiError} from "./config";

export const integrationStatus=()=>({api:!!endpointSettings(process.env,"API"),mcp:!!endpointSettings(process.env,"MCP")});
export async function reserveConnection(sessionId:string){
  const windowAt=new Date(Math.floor(Date.now()/3600000)*3600000);
  await db().$transaction(async tx=>{
    for(const [scope,max] of [["remote-integrations",120],["connect-"+sessionId,40]] as const){
      const rows=await tx.$queryRaw<{counter:number}[]>`INSERT INTO "meshmind"."QuotaWindow" ("scope","windowAt","counter") VALUES (${scope},${windowAt},1) ON CONFLICT ("scope","windowAt") DO UPDATE SET "counter"="QuotaWindow"."counter"+1 WHERE "QuotaWindow"."counter"<${max} RETURNING "counter"`;
      if(!rows.length)throw new ApiError(429,"connector_quota_reached");
    }
  });
}
async function readResponse(response:Response){
  if(!response.ok){await response.body?.cancel();throw new ApiError(502,"connector_request_failed");}
  const reader=response.body?.getReader();if(!reader)throw new ApiError(502,"connector_invalid_response");
  const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();throw new ApiError(502,"connector_response_too_large");}chunks.push(value);}}
  finally{reader.releaseLock();}
  const raw=Buffer.concat(chunks).toString("utf8");
  const type=response.headers.get("Content-Type")??"";
  if(type.includes("application/json"))return [JSON.parse(raw)] as unknown[];
  if(type.includes("text/event-stream"))return raw.split(/\r?\n\r?\n/).flatMap(event=>{const data=event.split(/\r?\n/).filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trimStart()).join("\n");return data?[JSON.parse(data) as unknown]:[];});
  throw new ApiError(502,"connector_invalid_response");
}
export async function remoteConnection(sessionId:string,kind:"api"|"mcp"){
  const settings=endpointSettings(process.env,kind==="api"?"API":"MCP");
  if(!settings)throw new ApiError(503,"connector_not_configured");
  await reserveConnection(sessionId);
  const id=randomUUID();
  try{
    const response=await fetch(settings.url,{method:kind==="api"?"GET":"POST",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6000),headers:{Accept:kind==="api"?"application/json":"application/json, text/event-stream",...(settings.token?{Authorization:"Bearer "+settings.token}:{}),...(kind==="mcp"?{"Content-Type":"application/json","MCP-Protocol-Version":MCP_VERSION,"Mcp-Method":"tools/list"}:{})},...(kind==="mcp"?{body:JSON.stringify(mcpRequest("tools/list",id))}:{})});
    const messages=await readResponse(response);
    const result=kind==="api"?{kind,quality:inspection(validateDataset(messages[0]))}:(()=>{
      const result=messages.map(message=>mcpToolList.safeParse(message)).find(item=>item.success&&item.data.id===id);
      if(!result?.success)throw new ApiError(502,"connector_invalid_response");
      return {kind,tools:result.data.result.tools.slice(0,30).map(tool=>tool.name),partial:result.data.result.tools.length>30||!!result.data.result.nextCursor};
    })();
    // Only operation and outcome: never store remote content, access tokens or endpoint URL.
    await db().integrationEvent.create({data:{sessionId,kind,outcome:"success"}});
    return result;
  }catch(error){
    await db().integrationEvent.create({data:{sessionId,kind,outcome:"failed"}});
    if(error instanceof ApiError)throw error;
    throw new ApiError(502,"connector_invalid_response");
  }
}
