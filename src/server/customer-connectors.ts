import "server-only";
import {randomUUID} from "node:crypto";
import {Resolver} from "node:dns/promises";
import {request} from "node:https";
import {z} from "zod";
import {MCP_VERSION} from "@/domain/integrations";
import {publicEndpoint,publicIPv4,connectorRows,listImportTools,mcpImportRows,type ConnectorInput} from "@/domain/customer-connectors";
import {inspection} from "@/domain/customer-tools";
import {ApiError} from "./config";
import {db} from "./db";
import {reserveConnection} from "./integrations";

export async function pinnedAddress(url:URL,resolve:(host:string)=>Promise<string[]> = host=>new Resolver({timeout:2500,tries:1}).resolve4(host)){
  const answers=await resolve(url.hostname);
  if(!answers.length||answers.some(ip=>!publicIPv4(ip)))throw new ApiError(400,"endpoint_not_public");
  return answers[0];
}
async function httpsJson(url:URL,ip:string,token:string|undefined,body?:object,methodName?:string,tool?:string){
  return new Promise<unknown[]>((resolve,reject)=>{
    let completed=false;
    const finish=(error:unknown,result?:unknown[])=>{if(completed)return;completed=true;clearTimeout(timer);if(error)reject(error);else resolve(result??[]);};
    // Connect to the validated DNS result, while preserving hostname/SNI for TLS.
    // Never follow redirects or resolve the hostname again.
    const req=request(url,{method:body?"POST":"GET",agent:false,family:4,rejectUnauthorized:true,lookup:(_hostname,_opts,callback)=>callback(null,ip,4),
      headers:{Accept:body?"application/json, text/event-stream":"application/json",...(token?{Authorization:"Bearer "+token}:{}),...(body?{"Content-Type":"application/json","MCP-Protocol-Version":MCP_VERSION,"Mcp-Method":methodName??"tools/list",...(tool?{"Mcp-Name":tool}:{})}:{})}},
      res=>{
        if(!res.statusCode||res.statusCode<200||res.statusCode>=300){res.destroy();finish(new ApiError(502,res.statusCode===401||res.statusCode===403?"remote_auth_rejected":"remote_http_error"));return;}
        const type=String(res.headers["content-type"]??"");let size=0;const chunks:Buffer[]=[];
        res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>65_536){res.destroy();finish(new ApiError(502,"remote_response_too_large"));}else chunks.push(chunk);});
        res.on("error",error=>finish(error));
        res.on("end",()=>{try{
          const raw=Buffer.concat(chunks).toString("utf8");
          if(type.includes("application/json"))finish(null,[JSON.parse(raw)]);
          else if(type.includes("text/event-stream"))finish(null,raw.split(/\r?\n\r?\n/).flatMap(event=>{const joined=event.split(/\r?\n/).filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trimStart()).join("\n");return joined?[JSON.parse(joined)]:[];}));
          else finish(new ApiError(502,"remote_invalid_content_type"));
        }catch(error){finish(error);}});
      });
    const timer=setTimeout(()=>{req.destroy();finish(new ApiError(504,"remote_timeout"));},8000);
    req.on("error",error=>finish(error));req.end(body?JSON.stringify(body):undefined);
  });
}
const meta={"io.modelcontextprotocol/protocolVersion":MCP_VERSION,"io.modelcontextprotocol/clientInfo":{name:"Meshmind",version:"0.1.0"},"io.modelcontextprotocol/clientCapabilities":{}};
export async function customerConnection(sessionId:string,input:ConnectorInput){
  const url=publicEndpoint(input.url);
  if(!url)throw new ApiError(400,"invalid_public_https_endpoint");
  await reserveConnection(sessionId);
  try{
    const ip=await pinnedAddress(url);
    let result;
    if(input.kind==="api"){
      const messages=await httpsJson(url,ip,input.token);
      const rows=connectorRows(messages[0]);result={kind:"api",rows,quality:inspection(rows)};
    }else{
      const id=randomUUID(),method="tools/list";
      const messages=await httpsJson(url,ip,input.token,{jsonrpc:"2.0",id,method,params:{_meta:meta}},method);
      const match=messages.find(message=>z.object({id:z.literal(id)}).safeParse(message).success);
      const list=listImportTools(match,id);
      if(!input.tool)result={kind:"mcp",...list};
      else{
        if(!list.tools.some(tool=>tool.name===input.tool&&tool.canImport))throw new ApiError(400,"tool_not_readonly_noargs");
        const callId=randomUUID(),callMethod="tools/call";
        const reply=await httpsJson(url,ip,input.token,{jsonrpc:"2.0",id:callId,method:callMethod,params:{_meta:meta,name:input.tool,arguments:{}}},callMethod,input.tool);
        const matching=reply.find(message=>z.object({id:z.literal(callId)}).safeParse(message).success);
        const rows=mcpImportRows(matching,callId);result={kind:"mcp",rows,quality:inspection(rows)};
      }
    }
    await db().integrationEvent.create({data:{sessionId,kind:input.kind,outcome:"success"}});
    return result;
  }catch(error){
    await db().integrationEvent.create({data:{sessionId,kind:input.kind,outcome:"failed"}});
    if(error instanceof ApiError)throw error;
    throw new ApiError(502,"remote_invalid_response");
  }
}
