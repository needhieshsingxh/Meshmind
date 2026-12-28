"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, Eye, EyeOff, Check, X, Network, FlaskConical, Users, History, Inbox, Database, ShieldCheck, Settings2, ChartNoAxesCombined, Download, Cable } from "lucide-react";
import { Brand } from "./brand";
import { PreferenceControls,usePreferences } from "./preferences";
import { AgentDirectory,DataQuality,Decisions,MissionComposer,ResultTools } from "./customer-tools";
import { Integrations } from "./integrations";
import {ProductDataSource} from "./product-data";
import {type AttendanceRow} from "@/domain/attendance";
import { MissionEvidence } from "./mission-evidence";
import { DecisionReport, MissionReadiness } from "./operator-tools";
import { buildDecisionPacket, previewMissionReadiness } from "@/domain/operator-tools";
import { scenarioLabels, scenarioDescriptions, type Scenario } from "@/domain/mission";
import type { getRun, listAgents, listRuns } from "@/server/runs";

type Run = Awaited<ReturnType<typeof getRun>>;
type Agent = Awaited<ReturnType<typeof listAgents>>[number];
type RunSummary = Awaited<ReturnType<typeof listRuns>>[number];
const active = (state: string) => ["QUEUED", "DISCOVERING", "ANALYZING", "VERIFYING"].includes(state);
const messages: Record<string, string> = {
  account_not_enabled:"Managed account access is not configured by the owner.",
  account_credentials_rejected:"Account or credentials not accepted. Check your email, confirmation and password.",
  product_account_not_configured:"Account sign-in requires the Supabase Auth URL and publishable key.",
  end_session_first:"Sign out of the current workspace before switching.",
  account_provider_unavailable:"The authentication service is temporarily unavailable. Check your connection and try again.",
  account_storage_unavailable:"Could not reach the account database. Try again in a moment; if it persists, check the server terminal for the account quota storage error.",
  storage_unavailable:"The database connection timed out or was unavailable. Please try again.",
  account_email_delivery_restricted:"This project cannot send confirmation emails to your address yet. Ask the owner to configure email delivery.",
  account_email_unconfirmed:"Confirm your email using the link in your inbox, then sign in.",
  account_signup_disabled:"New account registration is disabled in Supabase Auth. Ask the owner to enable email signup.",
  account_password_rejected:"Use a stronger password with at least 12 characters.",

  account_quota_reached:"Account request limit reached; try again next hour.",
  backend_not_configured: "The persistent workspace is not configured yet. Set the server environment variables or inspect the read-only fixture.",
  invalid_access_code: "That demo access code is not valid.",
  session_quota_reached: "The demo-session limit has been reached for this hour.",
  run_quota_reached: "This session has reached its mission limit.",
  active_run_exists: "A mission is already active. Resume or stop it before starting another.",
  session_required: "Your demo session has expired. Open a new session.",
  session_expired: "Your demo session has expired. Open a new session.",
  origin_denied: "Request origin does not match the configured application origin.",
  live_not_enabled: "Live Groq is disabled. Configure the server and explicitly enable live mode.",
  live_quota_reached: "Live mission limit reached for this session.",
  run_busy: "Waiting for the active model request.",
  server_error: "The server could not complete the request. Check the database connection and try again.",
};
class RequestError extends Error {
  constructor(public code: string, public status: number, issues?: { variable: string; message: string }[]) {
    super(code === "backend_not_configured"
      ? issues?.length ? "Check .env.local: " + issues.map(issue => issue.variable + " — " + issue.message).join(" ") : "The server configuration is incomplete. Run npm run config:check locally, then restart."
      : messages[code] ?? code.replaceAll("_", " "));
  }
}
async function request<T>(path: string, options?: { method?: "GET" | "POST" | "PATCH"; body?: object; signal?: AbortSignal }): Promise<T> {
  const response = await fetch(path, {
    method: options?.method ?? "GET", cache: "no-store", signal: options?.signal,
    ...(options?.body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) } : {}),
  });
  const data = await response.json() as T & { error?: string; configIssues?: { variable: string; message: string }[] };
  if (!response.ok) throw new RequestError(data.error ?? "server_error", response.status, data.configIssues);
  return data;
}
function friendly(error: unknown) { return error instanceof Error ? error.message : "Unexpected error"; }

export function Workspace({demoMode=false}:{demoMode?:boolean}) {
  const {t}=usePreferences();
  const [tab,setTab]=useState<"mission"|"directory"|"lab"|"history"|"decisions"|"data"|"privacy"|"settings"|"integrations">("mission");
  const [depth,setDepth]=useState<"standard"|"thorough">("standard");
  const [session, setSession] = useState<"loading" | "guest" | "active">("loading");
  const [accessCode, setAccessCode] = useState("");
  const [entry,setEntry]=useState<"signup"|"login">("login");
  const [accountEnabled,setAccountEnabled]=useState(false);
  const [email,setEmail]=useState("");
  const [sessionKind,setSessionKind]=useState<"demo"|"product"|null>(null);
  const [publicDemo,setPublicDemo]=useState(false);
  const [voiceEnabled,setVoiceEnabled]=useState(false);
  const [dataRows,setDataRows]=useState<AttendanceRow[]|null>(null);
  const [notice,setNotice]=useState("");
  const [password,setPassword]=useState("");
  const [passwordVisible,setPasswordVisible]=useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [history, setHistory] = useState<RunSummary[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [threshold, setThreshold] = useState(75);
  const [mode, setMode] = useState<"fixture"|"live">("fixture");
  const [live, setLive] = useState<{enabled:boolean;model:string|null}>({enabled:false,model:null});
  const [pollTick, setPollTick] = useState(0);

  const refreshLists = useCallback(async (signal?: AbortSignal) => {
    const [directory, runs] = await Promise.all([
      request<{ agents: Agent[] }>("/api/agents", { signal }),
      request<{ runs: RunSummary[]; live:{enabled:boolean;model:string|null} }>("/api/runs", { signal }),
    ]);
    setAgents(directory.agents);
    setHistory(runs.runs);
    setLive(runs.live);
    return runs.runs;
  }, []);
  const setFailure = useCallback((err: unknown) => {
    if (err instanceof RequestError && err.status === 401) {
      setSession("guest"); setRun(null); setAgents([]); setHistory([]);
    }
    setError(friendly(err));
  }, []);
  const hydrateWorkspace = useCallback(async (signal?: AbortSignal) => {
    const runs = await refreshLists(signal);
    const target = runs.find(item => active(item.state)) ?? runs[0];
    if (target) {
      const result = await request<{ run: Run }>("/api/runs/" + target.id, { signal });
      setRun(result.run);
    }
    setSession("active");
  }, [refreshLists]);

  useEffect(() => {
    const controller = new AbortController();
    request<{ authenticated: boolean;productEnabled:boolean;kind:"demo"|"product"|null;publicDemo:boolean;voiceEnabled:boolean }>("/api/session", { signal: controller.signal })
      .then(result => {setAccountEnabled(result.productEnabled);setPublicDemo(result.publicDemo);setVoiceEnabled(result.voiceEnabled);setSessionKind(result.kind);if(new URLSearchParams(window.location.search).get("entry")==="signup")setEntry("signup");return result.authenticated&&result.kind===(demoMode?"demo":"product") ? hydrateWorkspace(controller.signal) : setSession("guest");})
      .catch(err => { if (!controller.signal.aborted) { setSession("guest"); setFailure(err); } });
    return () => controller.abort();
  }, [hydrateWorkspace, setFailure,demoMode]);

  const runId = run?.id, version = run?.version, state = run?.state;
  useEffect(() => {
    if (!runId || version === undefined || !state || !active(state) || paused || stopping || session !== "active") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await request<{ run: Run }>("/api/runs/" + runId + "/step", { method: "POST", body: { version }, signal: controller.signal });
        if (controller.signal.aborted) return;
        setRun(previous => previous?.id === runId && previous.version <= result.run.version ? result.run : previous);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof RequestError && err.status === 409) {
          try {
            const result = await request<{ run: Run }>("/api/runs/" + runId, { signal: controller.signal });
            if (!controller.signal.aborted) { setRun(previous => previous?.id === runId && previous.version <= result.run.version ? result.run : previous); setPollTick(tick=>tick+1); }
          } catch (refreshError) { if (!controller.signal.aborted) { setPaused(true); setFailure(refreshError); } }
        } else { setPaused(true); setFailure(err); }
      }
    }, 850);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [runId, version, state, paused, stopping, session, setFailure, pollTick]);

  useEffect(() => {
    if (!state || active(state)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => { refreshLists(controller.signal).catch(err => { if (!controller.signal.aborted) setFailure(err); }); }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [state, refreshLists, setFailure]);

  async function openGuest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");setNotice("");setPasswordVisible(false);
    try {
      if(demoMode){await request("/api/session",{method:"POST",body:{accessCode}});setSessionKind("demo");}
      else{const result=await request<{pending?:boolean}>("/api/session/product",{method:"POST",body:{action:entry,email,password}});
        if(result.pending){setNotice("Check your email for a confirmation link. After confirming, sign in here.");setPassword("");setEntry("login");return;}setSessionKind("product");}
      setPassword("");
      setAccessCode("");
      await hydrateWorkspace();
    } catch (err) { setPassword("");setFailure(err); }
    finally { setBusy(false); }
  }
  async function startRun(scenario:Scenario="normal",selectedThreshold=threshold) {
    if(!demoMode&&!dataRows){setError("Import attendance records first.");return;}
    const consent=!demoMode&&mode==="live";
    if(consent&&!window.confirm("Send these pseudonymous rows and the threshold to Groq for analysis? No email or account data is sent."))return;
    setBusy(true); setError(""); setPaused(false);
    try {
      const result = await request<{ run: Run }>("/api/runs", { method: "POST", body: { scenario, mode:scenario==="normal"?mode:"fixture", threshold:selectedThreshold, depth,...(!demoMode&&dataRows?{sourceRows:dataRows,...(consent?{externalConsent:true}:{})}:{}) } });
      setRun(result.run); setTab("mission");
      await refreshLists();
    } catch (err) { setFailure(err); }
    finally { setBusy(false); }
  }
  async function stopRun() {
    if (!run) return;
    setStopping(true); setError("");
    try {
      const result = await request<{ run: Run }>("/api/runs/" + run.id + "/cancel", { method: "POST", body: {} });
      setRun(previous => previous?.id === result.run.id && previous.version <= result.run.version ? result.run : previous);
    } catch (err) { setPaused(true); setFailure(err); }
    finally { setStopping(false); }
  }
  async function selectRun(id: string) {
    if(run&&active(run.state)&&run.id!==id){setError("Stop or finish the active mission before opening a different run.");return;}
    setBusy(true); setError(""); setPaused(false);
    try { const result = await request<{ run: Run }>("/api/runs/" + id); setRun(result.run); setTab("mission"); }
    catch (err) { setFailure(err); }
    finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true); setPaused(true);
    try {
      await request("/api/session/logout", { method: "POST", body: {} });
      setSession("guest");setSessionKind(null);setDataRows(null); setRun(null); setAgents([]); setHistory([]); setSelectedAgent(null); setMode("fixture"); setTab("mission");
    } catch (err) { setFailure(err); }
    finally { setBusy(false); }
  }

  async function resetJudge(){
    if(!window.confirm("Start a fresh isolated demo with the initial agent registry? Your current demo session will be closed."))return;
    setBusy(true);setError("");setPaused(true);
    try{await request("/api/session/reset",{method:"POST",body:{}});setRun(null);setHistory([]);setSelectedAgent(null);setMode("fixture");setThreshold(75);setTab("mission");setPaused(false);await hydrateWorkspace();}
    catch(err){setFailure(err);}finally{setBusy(false);}
  }
  async function toggleAgent(id:string,enabled:boolean){
    if(!enabled&&!window.confirm("Revoke this agent's access to future missions in this session?"))return;
    setBusy(true);setError("");
    try{const result=await request<{agents:Agent[]}>("/api/agents/"+id,{method:"PATCH",body:{enabled}});setAgents(result.agents);}
    catch(err){setFailure(err)}finally{setBusy(false)}
  }
  async function acknowledge(id:string){
    setBusy(true);setError("");
    try{const result=await request<{run:Run}>("/api/runs/"+id+"/review",{method:"POST",body:{}});if(run?.id===id)setRun(result.run);await refreshLists();}
    catch(err){setFailure(err)}finally{setBusy(false)}
  }
  function exportEvidence(){
    if(!run)return;
    const blob=new Blob([JSON.stringify({project:"Meshmind",syntheticOnly:demoMode,...run},null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="meshmind-"+run.id.slice(0,8)+".json";link.click();URL.revokeObjectURL(url);
  }
  const hasActive = !!(run && active(run.state)) || history.some(item=>active(item.state)&&item.id!==run?.id);
  const readiness=previewMissionReadiness(agents,mode,live.enabled);
  const packet=buildDecisionPacket(run);
  const assigned = run?.assignments ?? [];
  const delegated = run?.events.some(event => event.kind === "delegate" && event.accepted) ?? false;
  const submitted = run?.events.some(event => event.kind === "submit_report" && event.accepted) ?? false;
  const agent = agents.find(item => item.id === selectedAgent) ?? agents.find(item => item.id === assigned[0]?.agentId) ?? agents[0];
  return <>
    <header className="site-header app-bar"><Brand/><nav aria-label="Workspace navigation">{demoMode?<Link href="/preview">{t("Fixture preview","नमूना डेटा")}</Link>:<Link href="/">{t("Home","होम")}</Link>}<PreferenceControls/>{session === "active" && <>{demoMode&&<button onClick={resetJudge} disabled={busy||hasActive}>Reset demo</button>}<button onClick={logout} disabled={busy}>{demoMode?t("End session","सत्र समाप्त करें"):t("Sign out","साइन आउट")}</button></>}</nav></header>
    <main className={"workspace-page "+(session==="active"?"workspace-shell":"")}>
      {session === "loading" ? <p aria-live="polite">Checking workspace…</p> : session === "guest" ? <section className={"guest-panel "+(!demoMode?"account-panel":"")}>
        <p className="eyebrow">{demoMode?"Judge sandbox":"Your private workspace"}</p><h1>{demoMode?"Explore Meshmind.":entry==="signup"?"Create your account.":"Welcome back."}</h1>
        <p className="intro">{demoMode?"Run the sample mission, inspect verified work and test the security defenses without your own data.":entry==="signup"?"Get a private workspace for your attendance data, agents and verified reports.":"Sign in to access your attendance missions and agent network."}</p>
        {sessionKind&&sessionKind!==(demoMode?"demo":"product")?<><p className="muted">You are currently in the {sessionKind==="demo"?"judge demo":"private workspace"}. Sign out before switching; the existing workspace history will be retained.</p><div className="hero-actions"><button className="primary-button" disabled={busy} onClick={logout}>Sign out and continue</button><Link className="secondary-button" href={demoMode?"/workspace":"/demo"}>Return to current workspace</Link></div></>:<>
        {!demoMode&&<div className="entry-tabs">{(["signup","login"] as const).map(item=><button key={item} type="button" aria-pressed={entry===item} className={entry===item?"active-entry":""} onClick={()=>{setEntry(item);setPassword("");setPasswordVisible(false);setError("");setNotice("");}}>{item==="signup"?"Create account":"Sign in"}</button>)}</div>}
        {!demoMode&&!accountEnabled&&<p className="muted">Email accounts require the project’s Supabase Auth URL and publishable key. Ask the owner to finish setup.</p>}
        <form onSubmit={openGuest}>
          {!demoMode&&<><label htmlFor="email">Email address</label><input id="email" required type="email" maxLength={254} autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/><label htmlFor="account-password">Password</label><div className="password-field"><input id="account-password" required type={passwordVisible?"text":"password"} minLength={12} maxLength={128} autoComplete={entry==="signup"?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 12 characters"/><button className="icon-button" type="button" aria-label={passwordVisible?"Hide password":"Show password"} onClick={()=>setPasswordVisible(value=>!value)}>{passwordVisible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></>}
          {demoMode&&!publicDemo&&<><label htmlFor="access-code">Judge access code</label><input id="access-code" type="password" autoComplete="off" required maxLength={256} value={accessCode} onChange={e=>setAccessCode(e.target.value)}/></>}
          <button className="primary-button" disabled={busy||!demoMode&&!accountEnabled}>{busy?"Opening…":demoMode?"Launch demo":entry==="signup"?"Create account":"Sign in"} <ArrowUpRight size={16}/></button>
        </form></>}
        {notice&&<p className="form-feedback" role="status">{notice}</p>}
        {error && <p className="workspace-error guest-error" role="alert">{error}</p>}
        <Link className="text-link" href={demoMode?"/workspace?entry=signup":"/demo"}>{demoMode?"Create your own account instead":"Just exploring? Try the judge demo"} <ArrowUpRight size={15} aria-hidden="true"/></Link>
      </section> : <>
        <aside className="workspace-sidebar"><div className="sidebar-brand"><span>WORKSPACE</span><strong>{t("Mission network","मिशन नेटवर्क")}</strong></div><nav aria-label="Workspace sections">{([
          ["mission","Mission control","मिशन नियंत्रण",Network],["directory","Agent directory","एजेंट निर्देशिका",Users],["lab","Attack Lab","सुरक्षा प्रयोगशाला",FlaskConical],["history","Run history","मिशन इतिहास",History],["decisions","Decision inbox","निर्णय इनबॉक्स",Inbox],["data","Data quality","डेटा गुणवत्ता",Database],["integrations","Integrations","एकीकरण",Cable],["privacy","Privacy center","गोपनीयता केंद्र",ShieldCheck],["settings","Preferences","प्राथमिकताएं",Settings2]
        ] as const).filter(([key])=>demoMode||key!=="lab").map(([key,en,hi,Icon])=><button key={key} aria-current={tab===key?"page":undefined} className={tab===key?"sidebar-current":""} onClick={()=>setTab(key)}><Icon size={17}/><span>{t(en,hi)}</span>{key==="decisions"&&history.some(item=>(item.state==="REJECTED"||item.state==="FAILED")&&!item.reviewedAt)&&<i/>}</button>)}</nav><div className="sidebar-footer"><span className="success">●</span> {demoMode?t("Isolated demo session","सुरक्षित डेमो सत्र"):t("Private workspace","निजी कार्यस्थल")}<small>{agents.filter(agent=>agent.enabled).length} {t("enabled agents","सक्रिय एजेंट")}</small></div></aside>
        <div className="workspace-content">
        {error&&<p className="workspace-error" role="alert">{error}</p>}
        {tab!=="mission"&&hasActive&&<div className="active-notice"><span>A mission is active in this session.</span><button className="compact-button" onClick={()=>setTab("mission")}>View mission</button></div>}
        {tab==="mission"&&<>
        <div className="workspace-title"><div><p className="eyebrow">{run?.mode==="live"?"Live Groq analyst":demoMode?"Judge demo":"Attendance workspace"}</p><h1>{t("Mission control","मिशन नियंत्रण")}</h1><p className="muted">{run?scenarioLabels[run.scenario as Scenario]:demoMode?"Synthetic attendance analysis":"Your attendance analysis"} · {run?.threshold??threshold}% threshold</p></div><div className="workspace-actions">
          {run && active(run.state) ? <><button className="secondary-button stop-button" onClick={stopRun} disabled={stopping}>{stopping ? "Stopping…" : "Stop mission"}</button>{paused && <button className="primary-button" onClick={() => { setError(""); setPaused(false); }}>Resume</button>}</> : run&&<button className="secondary-button" onClick={exportEvidence}><Download size={16}/> Export evidence</button>}
        </div></div>
        {!demoMode&&<ProductDataSource rows={dataRows} onRows={setDataRows} disabled={busy||hasActive} openConnections={()=>setTab("integrations")}/>}
        {!hasActive&&<MissionReadiness readiness={readiness} onOpenDirectory={()=>setTab("directory")}/>}
        <MissionComposer threshold={threshold} setThreshold={setThreshold} mode={mode} setMode={setMode} depth={depth} setDepth={setDepth} live={live} disabled={busy||hasActive} startBlocked={!readiness.ready||!demoMode&&!dataRows} voiceEnabled={voiceEnabled} demoMode={demoMode} onStart={value=>startRun("normal",value)} lastRun={run}/>
        <p className="run-state" role="status">{run ? run.state.toLowerCase().replaceAll("_", " ") : "No mission started"} {run && <code>· {run.id.slice(0, 8)} · v{run.version}</code>}</p>
        <div className="mission-layout">
          <section className="mission-canvas" aria-label="Discovered agents"><div className="canvas-header"><span>Agent network</span><span>{assigned.length}/3 assigned</span></div><div className="mission-grid" aria-hidden="true"/><div className="mission-roles">{["PLANNER", "ANALYST", "VERIFIER"].map((role, index) => {
            const member = assigned.find(a => a.role === role);
            return <div key={role} className="mission-role-slot">{index > 0 && <span className={"mission-edge " + ((index === 1 ? delegated : submitted) ? "edge-recorded" : "")} aria-label={(index === 1 ? delegated : submitted) ? (index === 1 ? "Delegation recorded" : "Report submitted") : undefined}><span>{index === 1 && delegated ? "Delegated" : index === 2 && submitted ? "Report" : ""}</span></span>}<button disabled={!member} onClick={() => member && setSelectedAgent(member.agentId)} className={"mission-node" + (member?.agentId === agent?.id ? " node-selected" : "")}><span className="mission-orb" aria-hidden="true">{index===0?<Network size={25}/>:index===1?<ChartNoAxesCombined size={25}/>:<ShieldCheck size={25}/>}</span><strong>{member?.agent.name ?? "Pending"}</strong><small>{role.toLowerCase()}</small></button></div>;
          })}</div><p className="canvas-caption">{assigned.length ? "Selected from your session registry" : "Start a mission to discover the agents automatically."}</p></section>
          <aside className="mission-inspector"><h2>Agent inspector</h2>{agent ? <><h3>{agent.name}</h3><p className="muted">{agent.ownerLabel}</p><dl><dt>Reputation</dt><dd>{agent.reputation}/100</dd><dt>Capabilities</dt><dd>{agent.capabilities.join(", ")}</dd><dt>Permissions</dt><dd>{agent.permissions.join(", ")}</dd><dt>Public key fingerprint</dt><dd className="fingerprint">{agent.fingerprint}</dd><dt>Registry state</dt><dd>{agent.enabled ? "Enabled" : "Disabled"}</dd>{assigned.find(a => a.agentId === agent.id) && <><dt>Selection rationale</dt><dd>{assigned.find(a => a.agentId === agent.id)?.reason}</dd></>}</dl></> : <p>No registry loaded.</p>}<div className="agent-selectors">{agents.map(item => <button key={item.id} className={item.id === agent?.id ? "agent-current" : ""} onClick={() => setSelectedAgent(item.id)}>{item.name}</button>)}</div></aside>
        </div>
        {packet&&<DecisionReport packet={packet}/>}
        <div className="mission-detail-grid"><section className="pane"><h2>Action history</h2>{run?.events.length ? <ol className="event-list">{run.events.map(event => <li key={event.id}><span className={event.accepted ? "success" : "danger"}>{event.accepted ? <Check size={16} aria-hidden="true"/> : <X size={16} aria-hidden="true"/>}</span><div><strong>{event.kind.replaceAll("_", " ")}</strong><p>{event.reason}</p><time>{new Date(String(event.createdAt)).toLocaleTimeString()}</time>{event.envelope && <details><summary>Signature and evidence</summary><pre>{JSON.stringify({ envelope: event.envelope, evidence: event.evidence }, null, 2)}</pre></details>}</div></li>)}</ol> : <p className="muted">Events appear as the actual mission advances.</p>}</section>
          <section className="pane"><h2>{t("Mission evidence","मिशन साक्ष्य")}</h2><MissionEvidence run={run} agents={agents}/>{run?.discovery&&<details><summary>Discovery candidate ranking and rejection reasons</summary><pre>{JSON.stringify(run.discovery,null,2)}</pre></details>}</section></div>
        <ResultTools key={run?.id} run={run}/>
        </>}
        {tab==="lab"&&<section className="customer-panel attack-lab" aria-label="Attack lab"><div className="section-heading"><div><h2>{t("Attack Lab","सुरक्षा प्रयोगशाला")}</h2><p className="muted">Run bounded tests against your isolated agent registry. A successful defense intentionally rejects the attack.</p></div><span className="lab-label">Synthetic only</span></div><div className="attack-options">{(Object.keys(scenarioDescriptions) as Exclude<Scenario,"normal">[]).map(scenario=><article key={scenario}><div className="attack-symbol"><FlaskConical size={25}/></div><h3>{scenarioLabels[scenario]}</h3><p>{scenarioDescriptions[scenario]}</p><button className="secondary-button" disabled={busy||hasActive} onClick={()=>startRun(scenario)}>Run test <ArrowUpRight size={14}/></button></article>)}</div><h3 className="history-heading">Previous security runs</h3>{history.filter(item=>item.scenario!=="normal").map(item=><button className="history-row" disabled={busy||hasActive} key={item.id} onClick={()=>selectRun(item.id)}><span>{scenarioLabels[item.scenario as Scenario]}</span><span>{item.state} · {item.id.slice(0,8)}</span></button>)}</section>}
        {tab==="directory"&&<AgentDirectory agents={agents} onToggle={toggleAgent} disabled={busy||hasActive}/>}
        {tab==="history"&&<section className="customer-panel"><h2>{t("Run history","मिशन इतिहास")}</h2><p className="muted">Your isolated mission records; select a completed run to inspect the evidence.</p>{history.length?<div className="table-wrap"><table><thead><tr><th>Mission</th><th>Mode</th><th>Status</th><th>Threshold</th><th>Created</th></tr></thead><tbody>{history.map(item=><tr key={item.id}><td><button className="table-link" disabled={busy||hasActive&&item.id!==run?.id} onClick={()=>selectRun(item.id)}>{scenarioLabels[item.scenario as Scenario]}<small>{item.id.slice(0,8)}</small></button></td><td>{item.mode}</td><td>{item.state}</td><td>{item.threshold}%</td><td>{new Date(String(item.createdAt)).toLocaleString()}</td></tr>)}</tbody></table></div>:<p className="muted">No past missions.</p>}</section>}
        {tab==="decisions"&&<Decisions history={history} onOpen={selectRun} onReview={acknowledge} busy={busy}/>}
        {tab==="data"&&(demoMode?<DataQuality/>:<ProductDataSource rows={dataRows} onRows={setDataRows} disabled={busy||hasActive} openConnections={()=>setTab("integrations")}/>)}
        {tab==="integrations"&&<Integrations product={!demoMode} onUseRows={rows=>{setDataRows(rows);setTab("mission");}}/>}
        {tab==="privacy"&&<section className="customer-panel"><h2>{t("Privacy center","गोपनीयता केंद्र")}</h2><p className="muted">{demoMode?"This demo uses isolated, synthetic data.":"Your workspace keeps pseudonymous mission records. Your email is handled by Supabase Auth. Database credentials and agent private keys never reach the browser."}</p><div className="privacy-layout"><article><h3>Data access</h3><p>Selected run: {run?.id.slice(0,8)??"none"}</p><ul className="result-checks">{run?.events.filter(event=>["delegate","submit_report","verify_report","inference_started","inference_finished"].includes(event.kind)).map(event=><li key={event.id}><ShieldCheck size={16}/><span>{event.kind.replaceAll("_"," ")} · {event.reason}</span></li>)}</ul><p className="muted">Live mode sends only the selected attendance rows and threshold to the configured Groq endpoint with consent. Typed instructions are parsed locally. If you opt into voice, audio is sent to Groq for translation, not stored by Meshmind.</p></article><article><h3>Agent access</h3>{agents.map(item=><div className="privacy-agent" key={item.id}><span>{item.name} <small>{item.permissions.join(", ")||"no permissions"}</small></span><button className="compact-button" disabled={busy||hasActive} onClick={()=>toggleAgent(item.id,!item.enabled)}>{item.enabled?"Revoke":"Restore"}</button></div>)}{hasActive&&<p className="muted">Stop the active mission before changing agent access.</p>}</article></div><button className="secondary-button" onClick={()=>setTab("integrations")}>View connection activity</button> <button className="secondary-button" onClick={logout} disabled={busy}>End this session</button></section>}
        {tab==="settings"&&<section className="customer-panel"><h2>{t("Preferences","प्राथमिकताएं")}</h2><p className="muted">Appearance and language are stored on this device. Choose verification depth and analyst mode in the mission composer.</p><div className="settings-row"><div><h3>Appearance and language</h3><p>English / हिंदी · dark / light</p></div><PreferenceControls/></div><div className="settings-row"><div><h3>Live inference</h3><p>{live.enabled?live.model+" · enabled by owner":"Not enabled. Verified calculation remains available."}</p></div><span className={live.enabled?"success":"muted"}>{live.enabled?"Available":"Disabled"}</span></div><details open><summary>Contextual help</summary><p>Discover selects enabled agents with the required capability and permission. Reports are independently checked before reputation is credited. Security tests are available in the separate judge demo. The decision inbox records acknowledgement only.</p></details></section>}
        </div>
      </>}
      {error && session === "loading" && <p className="workspace-error" role="alert">{error}</p>}
    </main>
  </>;
}


