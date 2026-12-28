"use client";
import {useState} from "react";
import {Cable,Database,CheckCircle2,ArrowUpRight} from "lucide-react";
import type {AttendanceRow} from "@/domain/attendance";
import {publicEndpoint,connectorRows} from "@/domain/customer-connectors";
type Tool={name:string;canImport:boolean};
const errors:Record<string,string>={
  endpoint_not_public:"This hostname resolves to a blocked or private address.",
  invalid_public_https_endpoint:"Enter a public HTTPS URL without credentials, a query string or a custom port.",
  remote_auth_rejected:"The endpoint rejected the bearer token or requires another authentication method.",
  remote_invalid_response:"The server did not return supported MCP or attendance data. Check the endpoint format and protocol version.",
  remote_timeout:"The connection timed out. Check the endpoint or its network access.",
  remote_http_error:"The remote endpoint returned an error. Check its status and path.",
  connector_quota_reached:"Connection check limit reached. Try again later.",
  tool_not_readonly_noargs:"This tool is not declared read-only with no required arguments.",
};
export function CustomerConnections({onUseRows,onSuccess}:{onUseRows:(rows:AttendanceRow[])=>void;onSuccess:()=>void}){
  const [kind,setKind]=useState<"api"|"mcp">("api"),[url,setUrl]=useState(""),[token,setToken]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[tools,setTools]=useState<Tool[]>([]),[rows,setRows]=useState<AttendanceRow[]|null>(null),[partial,setPartial]=useState(false);
  function clearResult(){setTools([]);setRows(null);setError("");setPartial(false)}
  async function connect(tool?:string){
    if(!publicEndpoint(url)){setError(errors.invalid_public_https_endpoint);return;}
    if(!window.confirm(tool?"Call "+tool+" on your selected MCP server? Its read-only annotation is a declaration, not a guarantee. Only use a server you control or trust.":"Contact your selected public endpoint using the bearer token you entered? No current mission data is sent."))return;
    setBusy(true);setError("");setRows(null);if(!tool)setTools([]);
    try{
      const response=await fetch("/api/integrations/customer",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,url,...(token?{token}:{}),...(tool?{tool}:{}),consent:true})});
      const data=await response.json();if(!response.ok)throw new Error(errors[data.error]??"Connection failed. Try again or use a CSV file.");
      if(data.rows){setRows(connectorRows(data.rows));setToken("");}
      else{setTools(data.tools??[]);setPartial(!!data.partial);}
      onSuccess();
    }catch(err){setError(err instanceof Error?err.message:"Connection failed.");}
    finally{setBusy(false);}
  }
  return <section className="customer-connection-panel">
    <div className="section-heading"><div><h3>Connect your data</h3><p className="muted">Connect a trusted REST endpoint or MCP server and import its attendance records.</p></div></div>
    <div className="entry-tabs"><button type="button" disabled={busy} aria-pressed={kind==="api"} className={kind==="api"?"active-entry":""} onClick={()=>{setKind("api");setUrl("");setToken("");clearResult()}}><Database size={16}/> REST API</button><button type="button" disabled={busy} aria-pressed={kind==="mcp"} className={kind==="mcp"?"active-entry":""} onClick={()=>{setKind("mcp");setUrl("");setToken("");clearResult()}}><Cable size={16}/> MCP server</button></div>
    <form onSubmit={e=>{e.preventDefault();void connect()}} className="connector-form">
      <label htmlFor="personal-endpoint">Public HTTPS endpoint</label><input id="personal-endpoint" type="url" required disabled={busy} value={url} placeholder={kind==="api"?"https://api.example.com/attendance":"https://tools.example.com/mcp"} onChange={e=>{setUrl(e.target.value);clearResult()}}/>
      <label htmlFor="personal-token">Bearer token (optional)</label><input id="personal-token" type="password" autoComplete="off" disabled={busy} maxLength={1024} value={token} placeholder="Token for this endpoint only" onChange={e=>{setToken(e.target.value);clearResult()}}/>
      <button className="primary-button" disabled={busy||!url}>{busy?"Connecting…":kind==="api"?"Connect and preview":"Discover tools"} <ArrowUpRight size={16}/></button>
    </form>
    <p className="muted source-note">Credentials are sent only to the validated endpoint and are not saved. Public HTTPS only, no redirects, no private networks. MCP supports 2026-07-28 stateless HTTP; import requires a declared read-only tool with no required arguments. OAuth and general tool execution are not supported.</p>
    {error&&<p className="workspace-error" role="alert">{error}</p>}
    {tools.length>0&&<div className="connector-tools"><h3>Discovered tools</h3>{tools.map(tool=><div key={tool.name}><code>{tool.name}</code><span>{tool.canImport?"Declared read-only":"Not eligible for import"}</span><button className="compact-button" disabled={!tool.canImport||busy} onClick={()=>void connect(tool.name)}>Import output</button></div>)}{partial&&<p className="muted">First available page only.</p>}</div>}
    {rows&&<div className="source-summary"><CheckCircle2 size={19}/><strong>{rows.length} valid attendance records</strong><button className="primary-button" onClick={()=>{onUseRows(rows);setToken("");}}>Use data for next mission</button></div>}
  </section>
}
