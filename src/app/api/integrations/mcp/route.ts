import type {NextRequest} from "next/server";
import {mcpInput,MCP_VERSION,MCP_TOOL} from "@/domain/integrations";
import {attendanceFixture} from "@/fixtures/attendance";
import {apiFailure,enforceOrigin,json,readJson} from "@/server/http";
import {requireSession} from "@/server/sessions";
export const runtime="nodejs";
// Narrow in-app JSON-RPC MCP tool endpoint, not an OAuth server or arbitrary MCP proxy.
export async function POST(req:NextRequest){
  try{
    enforceOrigin(req);await requireSession(req);
    const value=mcpInput.safeParse(await readJson(req,4096));
    if(!value.success)return json({jsonrpc:"2.0",id:null,error:{code:-32602,message:"Only the in-app synthetic attendance tool is supported."}},400);
    const {id,method}=value.data;
    if(req.headers.get("MCP-Protocol-Version")!==MCP_VERSION||req.headers.get("Mcp-Method")!==method)return json({jsonrpc:"2.0",id,error:{code:-32600,message:"MCP headers do not match this request."}},400);
    const _meta={"io.modelcontextprotocol/serverInfo":{name:"Meshmind synthetic attendance",version:"0.1.0"}};
    return json({jsonrpc:"2.0",id,result:method==="tools/list"?{_meta,tools:[{name:MCP_TOOL,description:"Retrieve made-up attendance rows.",inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true}}]}:{_meta,content:[{type:"text",text:JSON.stringify(attendanceFixture)}],structuredContent:{synthetic:true,rows:attendanceFixture},isError:false}});
  }catch(error){return apiFailure(error);}
}
