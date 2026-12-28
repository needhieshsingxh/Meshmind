import {z} from "zod";
import {validateDataset} from "./attendance";
export const connectorInput=z.object({
  kind:z.enum(["api","mcp"]),
  url:z.string().max(700),
  token:z.string().regex(/^[\x21-\x7e]{0,1024}$/).optional(),
  tool:z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/).optional(),
  consent:z.literal(true),
}).strict().refine(input=>input.kind==="mcp"||!input.tool,"REST cannot execute MCP tools");
export type ConnectorInput=z.infer<typeof connectorInput>;
export function publicEndpoint(value:string){
  try{
    const url=new URL(value);
    if(url.protocol!=="https:"||url.port||url.username||url.password||url.hash||url.search||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname)||/\.(?:localhost|local|internal|invalid|test|onion|home|arpa)$/.test(url.hostname))return null;
    return url;
  }catch{return null;}
}
// Only globally routable IPv4 addresses. Reject loopback, private, CGNAT,
// link-local, documentation, benchmark, multicast, and special ranges.
export function publicIPv4(value:string){
  const parts=value.split(".");if(parts.length!==4||parts.some(p=>!/^\d{1,3}$/.test(p)||Number(p)>255||String(Number(p))!==p))return false;
  const [a,b,c]=parts.map(Number);
  return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
const listedTool=z.object({name:z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/),inputSchema:z.object({type:z.literal("object"),required:z.array(z.string()).optional()}).passthrough(),annotations:z.object({readOnlyHint:z.boolean().optional()}).optional()});
export function listImportTools(message:unknown,id:string){
  const response=z.object({jsonrpc:z.literal("2.0"),id:z.literal(id),result:z.object({tools:z.array(listedTool).max(100),nextCursor:z.string().optional()})}).parse(message);
  return {tools:response.result.tools.slice(0,30).map(tool=>({name:tool.name,canImport:tool.annotations?.readOnlyHint===true&&!tool.inputSchema.required?.length})),partial:response.result.tools.length>30||!!response.result.nextCursor};
}
export function connectorRows(input:unknown){
  if(Array.isArray(input))return validateDataset(input);
  return validateDataset(z.object({rows:z.unknown()}).parse(input).rows);
}
export function mcpImportRows(message:unknown,id:string){
  const res=z.object({jsonrpc:z.literal("2.0"),id:z.literal(id),result:z.object({isError:z.boolean().optional(),structuredContent:z.unknown().optional(),content:z.array(z.object({type:z.string(),text:z.string().max(24000).optional()})).max(8).optional()})}).parse(message);
  if(res.result.isError)throw new Error("remote_tool_error");
  if(res.result.structuredContent!==undefined)return connectorRows(res.result.structuredContent);
  const text=res.result.content?.find(c=>c.type==="text")?.text;if(!text)throw new Error("invalid_attendance_response");
  return connectorRows(JSON.parse(text));
}
