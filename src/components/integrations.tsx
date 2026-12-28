"use client";
import {useEffect,useState} from "react";
import {Cable,Database,CheckCircle2} from "lucide-react";
import {MCP_VERSION,mcpRequest} from "@/domain/integrations";
import {usePreferences} from "./preferences";
import {inspection} from "@/domain/customer-tools";
import {type AttendanceRow} from "@/domain/attendance";
import {CustomerConnections} from "./customer-connections";
type Info={configured:{api:boolean;mcp:boolean};events:{kind:string;outcome:string;createdAt:string}[]};
export function Integrations({product=false,onUseRows}:{product?:boolean;onUseRows?:(rows:AttendanceRow[])=>void}){
  const {t}=usePreferences();
  const [info,setInfo]=useState<Info|null>(null),[result,setResult]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[listed,setListed]=useState(false);
  async function getInfo(){const res=await fetch("/api/integrations",{cache:"no-store"});if(!res.ok)throw new Error("Integration status could not be loaded.");setInfo(await res.json());}
  useEffect(()=>{const c=new AbortController();fetch("/api/integrations",{signal:c.signal,cache:"no-store"}).then(async res=>{if(!res.ok)throw new Error();setInfo(await res.json());}).catch(()=>{if(!c.signal.aborted)setError("Integration status could not be loaded.");});return()=>c.abort();},[]);
  async function action(kind:"fixture"|"list"|"call"|"api"|"mcp"){
    if((kind==="api"||kind==="mcp")&&!window.confirm("Contact the owner-configured synthetic endpoint? No mission data will be sent."))return;
    setBusy(true);setError("");setResult("");
    try{
      if(kind==="fixture"){
        const response=await fetch("/api/integrations/fixture",{cache:"no-store"});if(!response.ok)throw new Error("Synthetic API request failed.");
        const data=await response.json();setResult(JSON.stringify({source:"Built-in API",quality:inspection(data.rows),rows:data.rows},null,2));
      }else if(kind==="list"||kind==="call"){
        const method=kind==="list"?"tools/list":"tools/call";
        const response=await fetch("/api/integrations/mcp",{method:"POST",headers:{"Content-Type":"application/json","MCP-Protocol-Version":MCP_VERSION,"Mcp-Method":method},body:JSON.stringify(mcpRequest(method,crypto.randomUUID()))});
        const data=await response.json();
        if(!response.ok||data.error||!data.result){if(kind==="list")setListed(false);throw new Error("MCP request failed (HTTP "+response.status+"). "+(response.status===401?"Session expired. Sign in again.":response.status===403?"Request origin denied. Verify APP_ORIGIN.":response.status===400?"Protocol or request format rejected.":"Check server and database connection."));}
        setResult(JSON.stringify(data.result,null,2));if(kind==="list")setListed(true);
      }else{
        const response=await fetch("/api/integrations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,consent:true})});
        if(!response.ok){const body=await response.json();throw new Error(String(body.error??"Connection failed").replaceAll("_"," "));}
        setResult(JSON.stringify(await response.json(),null,2));await getInfo();
      }
    }catch(err){setError(err instanceof Error?err.message:"Connection failed.");if(kind==="api"||kind==="mcp")await getInfo().catch(()=>undefined);}
    finally{setBusy(false);}
  }
  return <section className="customer-panel"><h2>{t("Integrations","एकीकरण")}</h2><p className="muted">{product?"Bring your own data into a private mission. Nothing runs until you review and start it.":"Inspect sample data and discover available tools before granting access."}</p>
    {product&&onUseRows?<CustomerConnections onUseRows={onUseRows} onSuccess={()=>void getInfo().catch(()=>undefined)}/>:<><div className="connection-grid"><article><Database size={23}/><h3>Synthetic REST API</h3><p>Read the built-in attendance dataset and inspect its quality.</p><button className="secondary-button" disabled={busy} onClick={()=>action("fixture")}>{t("Read sample data","नमूना डेटा पढ़ें")}</button></article><article><Cable size={23}/><h3>Built-in MCP tool</h3><p>Discover and manually call a single read-only synthetic attendance tool.</p><div className="connection-actions"><button className="secondary-button" disabled={busy} onClick={()=>action("list")}>{t("Discover tools","टूल खोजें")}</button><button className="compact-button" disabled={busy||!listed} onClick={()=>action("call")}>{t("Call tool","टूल चलाएँ")}</button></div></article>
    <article><Database size={23}/><h3>Custom REST API</h3><p>{info?.configured.api?"Owner configuration available.":"Owner configuration required."} Retrieve schema-validated synthetic rows from the allowlisted endpoint.</p><button className="secondary-button" disabled={busy||!info?.configured.api} onClick={()=>action("api")}>{t("Test connection","कनेक्शन जाँचें")}</button></article>
    <article><Cable size={23}/><h3>Custom MCP server</h3><p>{info?.configured.mcp?"Owner configuration available.":"Owner configuration required."} Discover tool names only; remote tool execution and OAuth are not enabled.</p><button className="secondary-button" disabled={busy||!info?.configured.mcp} onClick={()=>action("mcp")}>{t("Discover remote tools","दूरस्थ टूल खोजें")}</button></article></div>
    {busy&&<p role="status">Checking connection…</p>}{error&&<p role="alert" className="workspace-error">{error}</p>}{result&&<div className="connection-result"><h3><CheckCircle2 size={17}/> Connection result</h3><pre>{result}</pre></div>}
    </>}<h3 className="history-heading">{t("Remote connection activity","दूरस्थ कनेक्शन गतिविधि")}</h3>{info?.events.length?<ul className="result-checks">{info.events.map((event,i)=><li key={i}><span>{event.kind.toUpperCase()} · {event.outcome} · {new Date(event.createdAt).toLocaleString()}</span></li>)}</ul>:<p className="muted">No remote connection activity recorded.</p>}
    {!product&&<details><summary>Configuration and limitations</summary><p>Only a project owner can configure an exact HTTPS host and server-side token using the environment. Redirects, arbitrary URLs, remote tool calls and real Google Drive accounts are not supported in this synthetic demo.</p></details>}
  </section>;
}

