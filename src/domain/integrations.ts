import { z } from "zod";
export const MCP_VERSION="2026-07-28";
export const MCP_TOOL="get_synthetic_attendance";
export function mcpRequest(method:"tools/list"|"tools/call",id:string){
  return {jsonrpc:"2.0",id,method,params:{_meta:{"io.modelcontextprotocol/protocolVersion":MCP_VERSION,"io.modelcontextprotocol/clientInfo":{name:"Meshmind",version:"0.1.0"},"io.modelcontextprotocol/clientCapabilities":{}},...(method==="tools/call"?{name:MCP_TOOL,arguments:{}}:{})}};
}
export const mcpInput=z.object({jsonrpc:z.literal("2.0"),id:z.string().min(1).max(64),method:z.enum(["tools/list","tools/call"]),params:z.object({_meta:z.object({"io.modelcontextprotocol/protocolVersion":z.literal(MCP_VERSION)}),name:z.literal(MCP_TOOL).optional(),arguments:z.object({}).strict().optional()}).strict()}).strict().refine(v=>v.method==="tools/list"?v.params.name===undefined&&v.params.arguments===undefined:v.params.name===MCP_TOOL,"Unsupported built-in tool");
export function endpointSettings(env:Record<string,string|undefined>,kind:"API"|"MCP"){
  if(env.MESHMIND_REMOTE_CONNECTORS_ENABLED!=="true")return null;
  const value=env["MESHMIND_"+kind+"_URL"],host=env["MESHMIND_"+kind+"_HOST"],token=env["MESHMIND_"+kind+"_TOKEN"];
  if(!value||!host||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(host)||host.endsWith(".local")||host.endsWith(".internal")||host.endsWith(".localhost")||value.length>512||token&&(!/^[\x21-\x7e]{1,2048}$/.test(token)))return null;
  try{const url=new URL(value);if(url.protocol!=="https:"||url.hostname!==host.toLowerCase()||url.port||url.username||url.password||url.search||url.hash)return null;return {url:url.href,token};}catch{return null;}
}
export const mcpToolList=z.object({jsonrpc:z.literal("2.0"),id:z.string(),result:z.object({tools:z.array(z.object({name:z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/)})).max(100),nextCursor:z.string().optional()})});
