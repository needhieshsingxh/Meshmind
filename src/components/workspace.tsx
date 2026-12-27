"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, X } from "lucide-react";
import { Brand } from "./brand";
import { MissionEvidence } from "./mission-evidence";
import { scenarioLabels, scenarioDescriptions, type Scenario } from "@/domain/mission";
import type { getRun, listAgents, listRuns } from "@/server/runs";

type Run = Awaited<ReturnType<typeof getRun>>;
type Agent = Awaited<ReturnType<typeof listAgents>>[number];
type RunSummary = Awaited<ReturnType<typeof listRuns>>[number];
const active = (state: string) => ["QUEUED", "DISCOVERING", "ANALYZING", "VERIFYING"].includes(state);
const messages: Record<string, string> = {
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
async function request<T>(path: string, options?: { method?: "GET" | "POST"; body?: object; signal?: AbortSignal }): Promise<T> {
  const response = await fetch(path, {
    method: options?.method ?? "GET", cache: "no-store", signal: options?.signal,
    ...(options?.body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) } : {}),
  });
  const data = await response.json() as T & { error?: string; configIssues?: { variable: string; message: string }[] };
  if (!response.ok) throw new RequestError(data.error ?? "server_error", response.status, data.configIssues);
  return data;
}
function friendly(error: unknown) { return error instanceof Error ? error.message : "Unexpected error"; }

export function Workspace() {
  const [session, setSession] = useState<"loading" | "guest" | "active">("loading");
  const [accessCode, setAccessCode] = useState("");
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
    request<{ authenticated: boolean }>("/api/session", { signal: controller.signal })
      .then(result => result.authenticated ? hydrateWorkspace(controller.signal) : setSession("guest"))
      .catch(err => { if (!controller.signal.aborted) { setSession("guest"); setFailure(err); } });
    return () => controller.abort();
  }, [hydrateWorkspace, setFailure]);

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
    event.preventDefault(); setBusy(true); setError("");
    try {
      await request("/api/session", { method: "POST", body: { accessCode } });
      setAccessCode("");
      await hydrateWorkspace();
    } catch (err) { setFailure(err); }
    finally { setBusy(false); }
  }
  async function startRun(scenario:Scenario="normal") {
    setBusy(true); setError(""); setPaused(false);
    try {
      const result = await request<{ run: Run }>("/api/runs", { method: "POST", body: { scenario, mode:scenario==="normal"?mode:"fixture", threshold } });
      setRun(result.run);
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
    setBusy(true); setError(""); setPaused(false);
    try { const result = await request<{ run: Run }>("/api/runs/" + id); setRun(result.run); }
    catch (err) { setFailure(err); }
    finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true); setPaused(true);
    try {
      await request("/api/session/logout", { method: "POST", body: {} });
      setSession("guest"); setRun(null); setAgents([]); setHistory([]); setSelectedAgent(null); setMode("fixture");
    } catch (err) { setFailure(err); }
    finally { setBusy(false); }
  }

  const hasActive = !!(run && active(run.state)) || history.some(item=>active(item.state));
  const assigned = run?.assignments ?? [];
  const delegated = run?.events.some(event => event.kind === "delegate" && event.accepted) ?? false;
  const submitted = run?.events.some(event => event.kind === "submit_report" && event.accepted) ?? false;
  const agent = agents.find(item => item.id === selectedAgent) ?? agents.find(item => item.id === assigned[0]?.agentId) ?? agents[0];
  return <>
    <header className="site-header app-bar"><Brand/><nav aria-label="Workspace navigation"><Link href="/preview">Fixture preview</Link>{session === "active" && <button onClick={logout} disabled={busy}>End session</button>}</nav></header>
    <main className="workspace-page">
      {session === "loading" ? <p aria-live="polite">Checking demo session…</p> : session === "guest" ? <section className="guest-panel">
        <p className="eyebrow">Controlled synthetic demo</p><h1>Enter the workspace.</h1>
        <p className="intro">A temporary, isolated demo session. Use the access code configured by the project owner; no personal information or regular account password is needed.</p>
        <form onSubmit={openGuest}><label htmlFor="access-code">Demo access code</label><input id="access-code" type="password" autoComplete="off" required maxLength={256} value={accessCode} onChange={e => setAccessCode(e.target.value)}/><button className="primary-button" disabled={busy}>{busy ? "Opening…" : "Open demo"}</button></form>
        {error && <p className="workspace-error guest-error" role="alert">{error}</p>}
        <Link className="text-link" href="/preview">Continue to the read-only preview instead <ArrowUpRight size={15} aria-hidden="true"/></Link>
      </section> : <>
        <div className="workspace-title"><div><p className="eyebrow">{run?.mode==="live"?"Live Groq analyst":"Persistent fixture mode"}</p><h1>Mission control</h1><p className="muted">{run?scenarioLabels[run.scenario as Scenario]:"Synthetic attendance analysis"} · {run?.threshold??threshold}% threshold</p></div><div className="workspace-actions">
          {run && active(run.state) ? <><button className="secondary-button stop-button" onClick={stopRun} disabled={stopping}>{stopping ? "Stopping…" : "Stop mission"}</button>{paused && <button className="primary-button" onClick={() => { setError(""); setPaused(false); }}>Resume</button>}</> : <button className="primary-button" onClick={()=>startRun()} disabled={busy || history.some(item => active(item.state) && item.id !== run?.id)}>Start mission <ArrowUpRight size={16} aria-hidden="true"/></button>}
        </div></div>
        <section className="mission-config" aria-label="Mission settings"><div><label htmlFor="mission-threshold">Attendance threshold</label><div className="threshold-field"><input id="mission-threshold" type="number" min={1} max={100} value={threshold} disabled={hasActive} onChange={e=>setThreshold(Math.max(1,Math.min(100,Math.floor(Number(e.target.value)||1))))}/><span>%</span></div></div><div><label htmlFor="mission-mode">Analyst execution</label><select id="mission-mode" value={mode} disabled={hasActive} onChange={e=>setMode(e.target.value==="live"?"live":"fixture")}><option value="fixture">Deterministic fixture</option><option value="live" disabled={!live.enabled}>Live Groq {live.enabled?live.model:"(not enabled)"}</option></select></div><p className="muted">Only synthetic records. Both modes use independent verification.</p></section>
        <section className="attack-lab" aria-label="Attack lab"><div className="section-heading"><div><h2>Attack Lab</h2><p className="muted">Run bounded tests against your isolated agent registry.</p></div><span className="lab-label">Synthetic only</span></div><div className="attack-options">{(Object.keys(scenarioDescriptions) as Exclude<Scenario,"normal">[]).map(scenario=><article key={scenario}><h3>{scenarioLabels[scenario]}</h3><p>{scenarioDescriptions[scenario]}</p><button className="secondary-button" disabled={busy||hasActive} onClick={()=>startRun(scenario)}>Run test <ArrowUpRight size={14}/></button></article>)}</div></section>
        <p className="run-state" role="status">{run ? run.state.toLowerCase().replaceAll("_", " ") : "No mission started"} {run && <code>· {run.id.slice(0, 8)} · v{run.version}</code>}</p>
        <div className="mission-layout">
          <section className="mission-canvas" aria-label="Discovered agents"><div className="mission-grid" aria-hidden="true"/><div className="mission-roles">{["PLANNER", "ANALYST", "VERIFIER"].map((role, index) => {
            const member = assigned.find(a => a.role === role);
            return <div key={role} className="mission-role-slot">{index > 0 && <span className={"mission-edge " + ((index === 1 ? delegated : submitted) ? "edge-recorded" : "")} aria-label={(index === 1 ? delegated : submitted) ? (index === 1 ? "Delegation recorded" : "Report submitted") : undefined}><span>{index === 1 && delegated ? "Delegated" : index === 2 && submitted ? "Report" : ""}</span></span>}<button disabled={!member} onClick={() => member && setSelectedAgent(member.agentId)} className={"mission-node" + (member?.agentId === agent?.id ? " node-selected" : "")}><span className="mission-orb" aria-hidden="true"/><strong>{member?.agent.name ?? "Pending"}</strong><small>{role.toLowerCase()}</small></button></div>;
          })}</div><p className="canvas-caption">{assigned.length ? "Selected from your session registry" : "Start a mission to discover the agents automatically."}</p></section>
          <aside className="mission-inspector"><h2>Agent inspector</h2>{agent ? <><h3>{agent.name}</h3><p className="muted">{agent.ownerLabel}</p><dl><dt>Reputation</dt><dd>{agent.reputation}/100</dd><dt>Capabilities</dt><dd>{agent.capabilities.join(", ")}</dd><dt>Permissions</dt><dd>{agent.permissions.join(", ")}</dd><dt>Public key fingerprint</dt><dd className="fingerprint">{agent.fingerprint}</dd><dt>Registry state</dt><dd>{agent.enabled ? "Enabled" : "Disabled"}</dd>{assigned.find(a => a.agentId === agent.id) && <><dt>Selection rationale</dt><dd>{assigned.find(a => a.agentId === agent.id)?.reason}</dd></>}</dl></> : <p>No registry loaded.</p>}<div className="agent-selectors">{agents.map(item => <button key={item.id} className={item.id === agent?.id ? "agent-current" : ""} onClick={() => setSelectedAgent(item.id)}>{item.name}</button>)}</div></aside>
        </div>
        <div className="mission-detail-grid"><section className="pane"><h2>Action history</h2>{run?.events.length ? <ol className="event-list">{run.events.map(event => <li key={event.id}><span className={event.accepted ? "success" : "danger"}>{event.accepted ? <Check size={16} aria-hidden="true"/> : <X size={16} aria-hidden="true"/>}</span><div><strong>{event.kind.replaceAll("_", " ")}</strong><p>{event.reason}</p><time>{new Date(String(event.createdAt)).toLocaleTimeString()}</time>{event.envelope && <details><summary>Signature and evidence</summary><pre>{JSON.stringify({ envelope: event.envelope, evidence: event.evidence }, null, 2)}</pre></details>}</div></li>)}</ol> : <p className="muted">Events appear as the actual mission advances.</p>}</section>
          <section className="pane"><h2>Mission evidence</h2><MissionEvidence run={run} agents={agents}/><h3 className="history-heading">Session missions</h3>{history.length ? <div className="history-list">{history.map(item => <button key={item.id} disabled={busy || item.id === runId} onClick={() => selectRun(item.id)}><span>{scenarioLabels[item.scenario as Scenario]} <code>{item.id.slice(0, 8)}</code></span><span>{item.id === runId ? state : item.state}</span></button>)}</div> : <p className="muted">No past missions.</p>}</section></div>
      </>}
      {error && session !== "guest" && <p className="workspace-error" role="alert">{error}</p>}
    </main>
  </>;
}
