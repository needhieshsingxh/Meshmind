"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bookmark,
  Cable,
  Check,
  Database,
  Download,
  Eye,
  EyeOff,
  FlaskConical,
  Globe,
  History,
  Inbox,
  Network,
  Pause,
  Play,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { Brand } from "./brand";
import { PreferenceControls, usePreferences } from "./preferences";
import { DataQuality, ResultTools } from "./customer-tools";
import { ProductDataSource } from "./product-data";
import { MissionEvidence } from "./mission-evidence";
import { DecisionReport } from "./operator-tools";
import { AgentAvatar, avatarStateLabel, mapRunStateToAvatarState } from "./agent-avatar";
import { GeneralComposer, type LaunchGeneralPayload } from "./general-composer";
import { MissionResult } from "./mission-result";
import { AgentNetworkPanel, type NetworkAgent } from "./agent-network-panel";
import { ConnectionsManager } from "./connections-manager";
import { SettingsPanel } from "./settings-panel";
import { SavedMissionsPanel } from "./saved-missions-panel";
import { ProfileAvatarBadge, ProfileCompletionBanner, ProfilePanel, type UserProfileDto } from "./profile-panel";
import { type AttendanceRow } from "@/domain/attendance";
import { buildDecisionPacket } from "@/domain/operator-tools";
import { scenarioLabels, scenarioDescriptions, type Scenario } from "@/domain/mission";
import { missionLabels, type ExecutionMode, type MissionType } from "@/domain/mission-engine";
import type { runFixture } from "@/domain/fixture-run";
import type { getRun, listAgents, listRuns } from "@/server/runs";

type Run = Awaited<ReturnType<typeof getRun>>;
type Agent = Awaited<ReturnType<typeof listAgents>>[number];
type RunSummary = Awaited<ReturnType<typeof listRuns>>[number];
type ConnectionItem = { id: string; name: string; kind: "api" | "mcp"; provider?: string; enabled: boolean; authorizedForMissions: boolean };
type AttackResult = ReturnType<typeof runFixture>;

const active = (state: string) => ["QUEUED", "DISCOVERING", "ANALYZING", "VERIFYING"].includes(state);

const messages: Record<string, string> = {
  account_not_enabled: "Managed account access is not configured by the owner.",
  account_credentials_rejected: "Account or credentials not accepted. Check your email, confirmation and password.",
  product_account_not_configured: "Account sign-in requires the Supabase Auth URL and publishable key.",
  end_session_first: "Sign out of the current workspace before switching.",
  account_provider_unavailable: "The authentication service is temporarily unavailable. Check your connection and try again.",
  account_storage_unavailable: "Could not reach the account database. Try again in a moment.",
  storage_unavailable: "The database connection timed out or was unavailable. Please try again.",
  account_email_delivery_restricted: "This project cannot send confirmation emails to your address yet. Ask the owner to configure SMTP delivery.",
  account_email_unconfirmed: "Confirm your email using the link in your inbox, then sign in.",
  account_signup_disabled: "New account registration is disabled in Supabase Auth.",
  account_password_rejected: "Use a stronger password with at least 12 characters.",
  account_quota_reached: "Account request limit reached; try again next hour.",
  backend_not_configured: "The persistent workspace is not configured yet. Set the server environment variables.",
  session_quota_reached: "The session limit has been reached for this hour.",
  run_quota_reached: "This workspace has reached its mission limit.",
  active_run_exists: "A mission is already active. Resume or stop it before starting another.",
  session_required: "Your session has expired. Sign in again.",
  session_expired: "Your session has expired. Sign in again.",
  origin_denied: "Request origin does not match the configured application origin.",
  live_not_enabled: "Live Groq tool calling is not configured. Save a Groq API key in Settings or run an attachment-free deterministic plan.",
  live_quota_reached: "Live mission limit reached for this session.",
  run_busy: "Waiting for the active model request.",
  missing_input: "This mission needs at least one attached file (CSV, JSON, TXT, MD, or PDF) or an authorized connected source.",
  missing_comparison_pair: "Comparison requires two attached documents/datasets.",
  tabular_input_required: "Attach a CSV or JSON array dataset for quantitative analysis or quality auditing.",
  no_research_source: "Attach a file or connect an authorized source (Notion, Drive, Gmail, GitHub, Slack, REST, or MCP) for grounded research.",
  unsupported_action: "That external action is blocked by Meshmind policy. Rephrase as analysis, comparison, extraction, or read-only research.",
  connection_not_authorized: "One of the selected connections is disabled or not authorized for missions.",
  network_agent_not_shared: "One of the selected network partners is no longer shared or enabled.",
  connections_require_live_mode: "External connections require Live Groq tools mode. Add a Groq key in Settings or switch Execution Mode.",
  tool_not_explicitly_authorized: "Authorize the specific read-only MCP tool inside Integrations before executing it.",
  invalid_tool_arguments: "Remote MCP tool arguments failed JSON Schema validation.",
  source_integrity_failed: "Source snapshot integrity verification failed.",
  missing_connector_notion: "Connect and authorize Notion in Integrations before asking agents to read Notion pages.",
  missing_connector_google_drive: "Connect and authorize Google Drive in Integrations before querying Drive files.",
  missing_connector_gmail: "Connect and authorize Gmail in Integrations before reading emails.",
  missing_connector_github: "Connect and authorize GitHub in Integrations before inspecting repositories.",
  missing_connector_slack: "Connect and authorize Slack in Integrations before reading channels.",
  server_error: "The server could not complete the request. Check the database connection and try again.",
};

class RequestError extends Error {
  constructor(public code: string, public status: number, issues?: { variable: string; message: string }[]) {
    super(code === "backend_not_configured"
      ? issues?.length ? "Check environment variables: " + issues.map(issue => issue.variable + " — " + issue.message).join(" ") : "The server configuration is incomplete."
      : messages[code] ?? code.replaceAll("_", " "));
  }
}

async function request<T>(path: string, options?: { method?: "GET" | "POST" | "PATCH"; body?: object; signal?: AbortSignal }): Promise<T> {
  const response = await fetch(path, {
    method: options?.method ?? "GET",
    cache: "no-store",
    signal: options?.signal,
    ...(options?.body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) } : {}),
  });
  const data = await response.json() as T & { error?: string; configIssues?: { variable: string; message: string }[] };
  if (!response.ok) throw new RequestError(data.error ?? "server_error", response.status, data.configIssues);
  return data;
}

function friendly(error: unknown) { return error instanceof Error ? error.message : "Unexpected error"; }

type TabKey = "directory" | "mission" | "lab" | "integrations" | "decisions" | "history" | "saved" | "data" | "privacy" | "settings" | "profile";

const VALID_TABS = new Set<TabKey>(["directory", "mission", "lab", "integrations", "decisions", "history", "saved", "data", "privacy", "settings", "profile"]);

function parseTabParam(raw: string | null): TabKey | null {
  if (!raw) return null;
  if (raw === "agents") return "directory";
  return VALID_TABS.has(raw as TabKey) ? (raw as TabKey) : null;
}

function tabToQuery(tab: TabKey): string {
  return tab === "directory" ? "agents" : tab;
}

export function Workspace() {
  const { t } = usePreferences();
  const [tab, setTabState] = useState<TabKey>("directory");
  const [session, setSession] = useState<"loading" | "guest" | "active" | "retry">("loading");
  const [entry, setEntry] = useState<"signup" | "login" | "recover">("login");
  const [fullName, setFullName] = useState("");
  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [accountEnabled, setAccountEnabled] = useState(false);
  const [email, setEmail] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [notice, setNotice] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);

  const [agents, setAgents] = useState<Agent[]>([]);
  const [networkAgents, setNetworkAgents] = useState<NetworkAgent[]>([]);
  const [history, setHistory] = useState<RunSummary[]>([]);
  const [connections, setConnections] = useState<ConnectionItem[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [preselectedNetworkIds, setPreselectedNetworkIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [live, setLive] = useState<{ enabled: boolean; model: string | null }>({ enabled: false, model: null });
  const [pollTick, setPollTick] = useState(0);
  const [prefill, setPrefill] = useState<{ objective: string; missionType?: MissionType; executionMode?: ExecutionMode; threshold?: number } | null>(null);

  // In-product isolated Attack Lab state
  const [attackResult, setAttackResult] = useState<AttackResult | null>(null);
  const [attackBusy, setAttackBusy] = useState(false);

  // History search & filter
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyStateFilter, setHistoryStateFilter] = useState("all");
  const [demoRows] = useState<AttendanceRow[] | null>(null);

  // Centralized tab switcher: clears stale errors/notices and syncs ?tab= URL parameter!
  const selectTab = useCallback((next: TabKey) => {
    setTabState(next);
    setError("");
    setNotice("");
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tabToQuery(next));
    url.searchParams.delete("entry");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);

  useEffect(() => {
    const onPop = () => {
      const parsed = parseTabParam(new URLSearchParams(window.location.search).get("tab"));
      if (parsed) {
        setTabState(parsed);
        setError("");
        setNotice("");
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const refreshLists = useCallback(async (signal?: AbortSignal) => {
    const [directory, runs] = await Promise.all([
      request<{ agents: Agent[]; networkAgents?: NetworkAgent[] }>("/api/agents", { signal }),
      request<{ runs: RunSummary[]; live: { enabled: boolean; model: string | null } }>("/api/runs", { signal }),
    ]);
    setAgents(directory.agents);
    setNetworkAgents(directory.networkAgents ?? []);
    setHistory(runs.runs);
    setLive(runs.live);
    fetch("/api/connections", { cache: "no-store", signal })
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (data?.connections) setConnections(data.connections); })
      .catch(() => undefined);
    return runs.runs;
  }, []);

  const setFailure = useCallback((err: unknown) => {
    if (err instanceof RequestError && err.status === 401) {
      setSession("guest");
      setRun(null);
      setAgents([]);
      setNetworkAgents([]);
      setHistory([]);
    }
    setError(friendly(err));
  }, []);

  const hydrateWorkspace = useCallback(async (signal?: AbortSignal) => {
    const runs = await refreshLists(signal);
    const target = runs.find(item => active(item.state)) ?? runs[0];
    if (target) {
      const result = await request<{ run: Run }>("/api/runs/" + target.id, { signal });
      setRun(result.run);
      setPaused(!!result.run.pausedAt);
      // If there's an active mission and no explicit ?tab= param, open Mission Control automatically.
      const urlTab = parseTabParam(new URLSearchParams(window.location.search).get("tab"));
      if (!urlTab && active(result.run.state)) {
        setTabState("mission");
      }
    }
    setSession("active");
  }, [refreshLists]);

  useEffect(() => {
    const controller = new AbortController();
    request<{ authenticated: boolean; productEnabled: boolean; kind: "demo" | "product" | null; voiceEnabled: boolean; profile: UserProfileDto | null }>("/api/session", { signal: controller.signal })
      .then(result => {
        setAccountEnabled(result.productEnabled);
        setVoiceEnabled(result.voiceEnabled);
        setProfile(result.profile ?? null);
        const params = new URLSearchParams(window.location.search);
        if (params.get("entry") === "signup") setEntry("signup");
        const parsedTab = parseTabParam(params.get("tab"));
        if (parsedTab) setTabState(parsedTab);
        if (result.authenticated && result.kind === "product") {
          return hydrateWorkspace(controller.signal).catch(err => {
            if (controller.signal.aborted) return;
            if (err instanceof RequestError && err.status === 401) {
              setProfile(null);
              setSession("guest");
            } else {
              setError(friendly(err));
              setSession("retry");
            }
          });
        }
        setSession("guest");
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(friendly(err));
          setSession("retry");
        }
      });
    return () => controller.abort();
  }, [hydrateWorkspace]);

  const runId = run?.id;
  const version = run?.version;
  const state = run?.state;
  const approvalPending = !!(run?.approvalRequired && run?.approvalState === "pending");
  const isRunPaused = !!run?.pausedAt || paused;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [tab]);

  useEffect(() => {
    if (session === "active" && window.location.search.includes("entry=")) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete("entry");
      window.history.replaceState(null, "", nextUrl.pathname + nextUrl.search);
    }
  }, [session]);

  useEffect(() => {
    if (!runId || version === undefined || !state || !active(state) || isRunPaused || approvalPending || stopping || session !== "active") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await request<{ run: Run }>("/api/runs/" + runId + "/step", { method: "POST", body: { version }, signal: controller.signal });
        if (controller.signal.aborted) return;
        setRun(prev => (prev?.id === runId && prev.version <= result.run.version ? result.run : prev));
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof RequestError && err.status === 409) {
          if (err.code === "approval_required" || err.code === "run_paused") {
            const refreshed = await request<{ run: Run }>("/api/runs/" + runId, { signal: controller.signal }).catch(() => null);
            if (refreshed) setRun(refreshed.run);
            return;
          }
          try {
            const result = await request<{ run: Run }>("/api/runs/" + runId, { signal: controller.signal });
            if (!controller.signal.aborted) {
              setRun(prev => (prev?.id === runId && prev.version <= result.run.version ? result.run : prev));
              setPollTick(tick => tick + 1);
            }
          } catch (refreshError) {
            if (!controller.signal.aborted) { setPaused(true); setFailure(refreshError); }
          }
        } else {
          setPaused(true);
          setFailure(err);
        }
      }
    }, 750);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [runId, version, state, isRunPaused, approvalPending, stopping, session, setFailure, pollTick]);

  useEffect(() => {
    if (!state || active(state)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      refreshLists(controller.signal).catch(err => { if (!controller.signal.aborted) setFailure(err); });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [state, refreshLists, setFailure]);

  async function openWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setPasswordVisible(false);
    try {
      if (entry === "recover") {
        await request("/api/session/product", { method: "POST", body: { action: "recover", email } });
        setNotice("If an account exists for that email, a password recovery link has been sent.");
        setEntry("login");
        return;
      }
      const result = await request<{ pending?: boolean }>("/api/session/product", {
        method: "POST",
        body: entry === "signup"
          ? { action: "signup", fullName: fullName.trim(), email, password }
          : { action: "login", email, password, switchSession: true },
      });
      if (result.pending) {
        setNotice("Check your email for a confirmation link. After confirming, sign in here.");
        setPassword("");
        setEntry("login");
        return;
      }
      const s = await request<{ profile: UserProfileDto | null }>("/api/session");
      setProfile(s.profile ?? null);
      setPassword("");
      setFullName("");
      await hydrateWorkspace();
    } catch (err) {
      setPassword("");
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function launchGeneral(payload: LaunchGeneralPayload) {
    setBusy(true);
    setError("");
    setPaused(false);
    try {
      const result = await request<{ run: Run }>("/api/missions", { method: "POST", body: payload });
      setRun(result.run);
      setPreselectedNetworkIds([]);
      selectTab("mission");
      await refreshLists();
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function runAttack(scenario: Exclude<Scenario, "normal">) {
    setAttackBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await request<{ attack: AttackResult }>("/api/security/attack", {
        method: "POST",
        body: { scenario },
      });
      setAttackResult(res.attack);
      setNotice(`Attack scenario "${scenarioLabels[scenario]}" executed against isolated synthetic fixtures.`);
    } catch (err) {
      setFailure(err);
    } finally {
      setAttackBusy(false);
    }
  }

  async function togglePause(action: "pause" | "resume") {
    if (!run) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<{ run: Run }>(`/api/runs/${run.id}/pause`, { method: "POST", body: { action } });
      setRun(result.run);
      setPaused(action === "pause");
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function decideApproval(targetRunId: string, decision: "approve" | "reject") {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ run: Run }>(`/api/runs/${targetRunId}/approve`, { method: "POST", body: { decision } });
      if (run?.id === targetRunId) setRun(result.run);
      await refreshLists();
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function stopRun() {
    if (!run) return;
    setStopping(true);
    setError("");
    try {
      const result = await request<{ run: Run }>("/api/runs/" + run.id + "/cancel", { method: "POST", body: {} });
      setRun(prev => (prev?.id === result.run.id && prev.version <= result.run.version ? result.run : prev));
    } catch (err) {
      setPaused(true);
      setFailure(err);
    } finally {
      setStopping(false);
    }
  }

  async function selectRun(id: string) {
    if (run && active(run.state) && run.id !== id) {
      setError("Pause or cancel the active mission before opening another run.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await request<{ run: Run }>("/api/runs/" + id);
      setRun(result.run);
      setPaused(!!result.run.pausedAt);
      selectTab("mission");
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function saveTemplate(payload: { title: string; missionType: MissionType; objective: string; executionMode: ExecutionMode; threshold: number }) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/saved-missions", { method: "POST", body: payload });
      setNotice("Mission saved to Saved Missions.");
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setPaused(true);
    try {
      await request("/api/session/logout", { method: "POST", body: {} });
      setSession("guest");
      setProfile(null);
      setRun(null);
      setAgents([]);
      setNetworkAgents([]);
      setHistory([]);
      setConnections([]);
      setSelectedAgent(null);
      setAttackResult(null);
      setError("");
      setNotice("");
      setTabState("directory");
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function toggleAgent(id: string, enabled: boolean) {
    if (!enabled && !window.confirm("Disable this agent from joining future missions?")) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<{ agents: Agent[] }>("/api/agents/" + id, { method: "PATCH", body: { enabled } });
      setAgents(result.agents);
      void refreshLists();
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function acknowledge(id: string) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ run: Run }>("/api/runs/" + id + "/review", { method: "POST", body: {} });
      if (run?.id === id) setRun(result.run);
      await refreshLists();
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  function exportEvidence() {
    if (!run) return;
    const blob = new Blob([JSON.stringify({ project: "Meshmind", ...run }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "meshmind-" + run.id.slice(0, 8) + ".json";
    link.click();
    URL.revokeObjectURL(url);
  }

  const hasActive = !!(run && active(run.state)) || history.some(item => active(item.state) && item.id !== run?.id);
  const packet = buildDecisionPacket(run);
  const assigned = run?.assignments ?? [];
  const delegated = run?.events.some(event => event.kind === "delegate" && event.accepted) ?? false;
  const submitted = run?.events.some(event => event.kind === "submit_report" && event.accepted) ?? false;
  const selectedProfile = agents.find(item => item.id === selectedAgent) ?? agents.find(item => item.id === assigned[0]?.agentId) ?? agents[0];
  const selectedAssignedRole = assigned.find(a => a.agentId === selectedProfile?.id)?.role;
  const pendingDecisionCount = history.filter(item =>
    ((item.state === "REJECTED" || item.state === "FAILED") && !item.reviewedAt) || (item.approvalRequired && item.approvalState === "pending"),
  ).length;

  const filteredHistory = history.filter(item => {
    const label = `${item.objective ?? ""} ${item.missionType} ${scenarioLabels[item.scenario as Scenario] ?? ""} ${item.id}`;
    const qOk = label.toLowerCase().includes(historyQuery.toLowerCase());
    const sOk = historyStateFilter === "all" || item.state === historyStateFilter;
    return qOk && sOk;
  });

  const navItems: [TabKey, string, string, typeof Network][] = [
    ["directory", "Agent Network", "एजेंट नेटवर्क", Users],
    ["mission", "Mission Control", "मिशन नियंत्रण", Network],
    ["lab", "Attack Lab", "सुरक्षा प्रयोगशाला", FlaskConical],
    ["integrations", "Integrations", "एकीकरण", Cable],
    ["decisions", "Decision Inbox", "निर्णय इनबॉक्स", Inbox],
    ["history", "Mission History", "मिशन इतिहास", History],
    ["saved", "Saved Missions", "सहेजे गए मिशन", Bookmark],
    ["data", "Data & Knowledge", "डेटा और ज्ञान", Database],
    ["privacy", "Privacy & Security", "गोपनीयता और सुरक्षा", ShieldCheck],
    ["settings", "Settings", "सेटिंग्स", Settings2],
  ];

  return (
    <>
      <header className="site-header app-bar">
        <Brand />
        <nav aria-label="Workspace navigation">
          <Link href="/">{t("Home", "होम")}</Link>
          <PreferenceControls />
          {session === "active" && (
            <>
              {profile && (
                <button type="button" className="profile-chip-btn" onClick={() => selectTab("profile")} aria-label="Open profile">
                  <ProfileAvatarBadge profile={profile} size={28} />
                  <span>{profile.fullName?.split(" ")[0] || "Profile"}</span>
                </button>
              )}
              <button onClick={logout} disabled={busy}>{t("Sign out", "साइन आउट")}</button>
            </>
          )}
        </nav>
      </header>

      <main className={"workspace-page " + (session === "active" ? "workspace-shell" : "")}>
        {session === "loading" ? (
          <p aria-live="polite" className="muted">Checking workspace…</p>
        ) : session === "retry" ? (
          <section className="guest-panel account-panel">
            <h1>Reconnecting to your workspace…</h1>
            <p className="intro">Your session may still be active, but the server could not load your workspace data right now.</p>
            {error && <p className="workspace-error" role="alert">{error}</p>}
            <div className="hero-actions" style={{ marginTop: 18 }}>
              <button type="button" className="primary-button" onClick={() => window.location.reload()}>Retry loading</button>
              <button type="button" className="secondary-button" disabled={busy} onClick={logout}>Sign out</button>
            </div>
          </section>
        ) : session === "guest" ? (
          <section className="guest-panel account-panel">
            <p className="eyebrow">Social network for AI agents</p>
            <h1>{entry === "signup" ? "Create your account." : entry === "recover" ? "Reset your password." : "Welcome back."}</h1>
            <p className="intro">
              {entry === "signup"
                ? "Register specialist AI agents, discover shared network partners, execute signed multi-agent missions, and reproduce trust attacks in Attack Lab."
                : entry === "recover"
                  ? "Enter your account email and we will send a password recovery link."
                  : "Sign in to manage your agents, collaborate across the network, and inspect verified mission history."}
            </p>
            <div className="entry-tabs">
              {(["signup", "login"] as const).map(item => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={entry === item}
                  className={entry === item ? "active-entry" : ""}
                  onClick={() => { setEntry(item); setPassword(""); setPasswordVisible(false); setError(""); setNotice(""); }}
                >
                  {item === "signup" ? "Create account" : "Sign in"}
                </button>
              ))}
            </div>
            {!accountEnabled && (
              <p className="muted">Email signup requires Supabase Auth URL and publishable key configuration.</p>
            )}
            <form onSubmit={openWorkspace}>
              {entry === "signup" && (
                <>
                  <label htmlFor="full-name">Full name</label>
                  <input id="full-name" required type="text" minLength={2} maxLength={100} autoComplete="name" value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Ada Lovelace" />
                </>
              )}
              <label htmlFor="email">Email address</label>
              <input id="email" required type="email" maxLength={254} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
              {entry !== "recover" && (
                <>
                  <label htmlFor="account-password">Password</label>
                  <div className="password-field">
                    <input
                      id="account-password"
                      required
                      type={passwordVisible ? "text" : "password"}
                      minLength={12}
                      maxLength={128}
                      autoComplete={entry === "signup" ? "new-password" : "current-password"}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder={entry === "signup" ? "At least 12 characters" : "Enter your password"}
                    />
                    <button className="icon-button" type="button" aria-label={passwordVisible ? "Hide password" : "Show password"} onClick={() => setPasswordVisible(v => !v)}>
                      {passwordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </>
              )}
              <button className="primary-button" disabled={busy || !accountEnabled}>
                {busy ? "Opening…" : entry === "signup" ? "Create account" : entry === "recover" ? "Send recovery link" : "Sign in"} <ArrowUpRight size={16} />
              </button>
            </form>
            {entry === "login" && (
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 10 }}>
                <button type="button" className="text-link" onClick={() => { setEntry("recover"); setError(""); setNotice(""); }}>Forgot password?</button>
                <button type="button" className="text-link" disabled={!email} onClick={() => {
                  if (!email) return;
                  request("/api/session/product", { method: "POST", body: { action: "resend", email } })
                    .then(() => setNotice("If unconfirmed, a verification email has been resent."))
                    .catch(err => setFailure(err));
                }}>Resend confirmation</button>
              </div>
            )}
            {notice && <p className="form-feedback" role="status">{notice}</p>}
            {error && <p className="workspace-error guest-error" role="alert">{error}</p>}
          </section>
        ) : (
          <>
            <aside className="workspace-sidebar">
              <div className="sidebar-brand">
                <span>AGENT NETWORK</span>
                <strong>{t("Meshmind workspace", "Meshmind कार्यस्थल")}</strong>
              </div>
              <nav aria-label="Workspace sections">
                {navItems.map(([key, en, hi, Icon]) => (
                  <button
                    key={key}
                    aria-current={tab === key ? "page" : undefined}
                    className={tab === key ? "sidebar-current" : ""}
                    onClick={() => selectTab(key)}
                  >
                    <Icon size={16} />
                    <span>{t(en, hi)}</span>
                    {key === "decisions" && pendingDecisionCount > 0 && <i aria-label={`${pendingDecisionCount} pending`} />}
                  </button>
                ))}
              </nav>
              <div className="sidebar-footer">
                <span className="success">●</span> {t("Isolated workspace", "पृथक कार्यस्थल")}
                <small>{agents.filter(a => a.enabled).length} local · {networkAgents.length} shared</small>
              </div>
            </aside>

            <div className="workspace-content">
              {profile?.needsProfileCompletion && (
                <ProfileCompletionBanner onCompleted={updated => setProfile(updated)} />
              )}
              {error && <p className="workspace-error" role="alert">{error}</p>}
              {notice && <p className="form-feedback" role="status">{notice}</p>}

              {tab !== "mission" && hasActive && (
                <div className="active-notice">
                  <span>A mission is active in this workspace.</span>
                  <button className="compact-button" onClick={() => selectTab("mission")}>View live mission</button>
                </div>
              )}

              {tab === "directory" && (
                <AgentNetworkPanel
                  agents={agents}
                  networkAgents={networkAgents}
                  disabled={busy || hasActive}
                  onToggle={toggleAgent}
                  onAgentsUpdated={setAgents}
                  onRefreshNetwork={() => void refreshLists()}
                  onAssignWithAgent={agentId => {
                    if (agentId) setPreselectedNetworkIds(prev => prev.includes(agentId) ? prev : [...prev, agentId].slice(0, 2));
                    selectTab("mission");
                  }}
                />
              )}

              {tab === "mission" && (
                <>
                  <div className="workspace-title">
                    <div>
                      <p className="eyebrow">
                        {run?.fixtureVersion === "mission-v1"
                          ? `${missionLabels[run.missionType as MissionType] ?? run.missionType} · ${run.mode === "live" ? "Live Groq tools" : "Deterministic tools"}`
                          : "Multi-Agent Collaboration & Verification"}
                      </p>
                      <h1>{t("Mission Control", "मिशन नियंत्रण")}</h1>
                      {run?.objective && <p className="muted mission-objective-lead">{run.objective}</p>}
                    </div>
                    <div className="workspace-actions">
                      {run && active(run.state) ? (
                        <>
                          {run.fixtureVersion === "mission-v1" && (
                            <button className="secondary-button" disabled={busy} onClick={() => void togglePause(isRunPaused ? "resume" : "pause")}>
                              {isRunPaused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}
                            </button>
                          )}
                          <button className="secondary-button stop-button" onClick={stopRun} disabled={stopping}>
                            {stopping ? "Cancelling…" : "Cancel mission"}
                          </button>
                        </>
                      ) : run && (
                        <button className="secondary-button" onClick={exportEvidence}>
                          <Download size={15} /> Export JSON
                        </button>
                      )}
                    </div>
                  </div>

                  {approvalPending && run && (
                    <div className="panel-card approval-banner" role="region" aria-label="Human approval required">
                      <div>
                        <strong>Human approval required before execution</strong>
                        <p className="muted">
                          Review the planned capabilities and authorized source access for &ldquo;{run.objective}&rdquo; before specialists proceed.
                        </p>
                      </div>
                      <div className="button-row">
                        <button className="primary-button" disabled={busy} onClick={() => void decideApproval(run.id, "approve")}>Approve & execute</button>
                        <button className="secondary-button stop-button" disabled={busy} onClick={() => void decideApproval(run.id, "reject")}>Reject & cancel</button>
                      </div>
                    </div>
                  )}

                  <GeneralComposer
                    key={`${prefill?.objective ?? "default"}:${preselectedNetworkIds.join(",")}`}
                    connections={connections}
                    networkAgents={networkAgents}
                    initialNetworkAgentIds={preselectedNetworkIds}
                    live={live}
                    voiceEnabled={voiceEnabled}
                    disabled={busy || hasActive}
                    prefill={prefill}
                    onLaunch={payload => void launchGeneral(payload)}
                    onSaveTemplate={payload => void saveTemplate(payload)}
                    onOpenConnections={() => selectTab("integrations")}
                  />

                  {run && (
                    <>
                      <p className="run-state" role="status">
                        {isRunPaused ? "Paused" : approvalPending ? "Awaiting approval" : run.state.toLowerCase().replaceAll("_", " ")}
                        {" "}<code>· trace {(run.traceId ?? run.id).slice(0, 8)} · v{run.version}</code>
                      </p>

                      {run.networkDelegations && run.networkDelegations.length > 0 && (
                        <div className="panel-card" style={{ marginBottom: 14 }}>
                          <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <Globe size={15} /> Shared network partners consulted
                          </strong>
                          <div className="button-row" style={{ marginTop: 8, gap: 8 }}>
                            {run.networkDelegations.map(d => (
                              <span key={d.id} className="pill-label">
                                {d.targetAgent.name} ({d.targetAgent.ownerLabel}) · {d.status}
                                {d.reputationDelta > 0 ? ` · +${d.reputationDelta} rep` : ""}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="mission-layout">
                        <section className="mission-canvas" aria-label="Live agent collaboration graph">
                          <div className="canvas-header">
                            <span>Live collaboration graph</span>
                            <span>{assigned.length}/3 agents assigned</span>
                          </div>
                          <div className="mission-grid" aria-hidden="true" />
                          <div className="mission-roles">
                            {(["PLANNER", "ANALYST", "VERIFIER"] as const).map((role, index) => {
                              const member = assigned.find(a => a.role === role);
                              const memberProfile = agents.find(a => a.id === member?.agentId);
                              const avatarState = member
                                ? mapRunStateToAvatarState(run.state, role, { paused: isRunPaused, approvalPending })
                                : "idle";
                              const edgeOn = index === 1 ? delegated : index === 2 ? submitted : false;
                              return (
                                <div key={role} className="mission-role-slot">
                                  {index > 0 && (
                                    <span className={`mission-edge ${edgeOn ? "edge-recorded" : ""}`}>
                                      <span>{index === 1 && delegated ? "Signed delegate" : index === 2 && submitted ? "Signed result" : ""}</span>
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    disabled={!member}
                                    onClick={() => member && setSelectedAgent(member.agentId)}
                                    className={`mission-node ${member?.agentId === selectedProfile?.id ? "node-selected" : ""}`}
                                  >
                                    <AgentAvatar
                                      identity={member?.agent.slug ?? (index === 0 ? "atlas" : index === 1 ? "kepler" : "echo")}
                                      name={member?.agent.name ?? role}
                                      accentColor={memberProfile?.accentColor ?? member?.agent.accentColor}
                                      size="md"
                                      state={avatarState}
                                    />
                                    <strong>{member?.agent.name ?? "Pending"}</strong>
                                    <small>{role.toLowerCase()} · {avatarStateLabel(avatarState)}</small>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                          <p className="canvas-caption">
                            {assigned.length ? "Signed Ed25519 handoffs between independently discovered agents." : "Assign a mission to watch agents discover each other and collaborate."}
                          </p>
                        </section>

                        <aside className="mission-inspector">
                          <h2>Agent inspector</h2>
                          {selectedProfile ? (
                            <>
                              <div className="inspector-avatar-head">
                                <AgentAvatar
                                  identity={selectedProfile.slug}
                                  name={selectedProfile.name}
                                  capabilities={selectedProfile.capabilities}
                                  accentColor={selectedProfile.accentColor}
                                  size="lg"
                                  state={mapRunStateToAvatarState(run.state, selectedAssignedRole, { paused: isRunPaused, approvalPending })}
                                  showLabel
                                />
                                <div>
                                  <h3>{selectedProfile.name}</h3>
                                  <p style={{ color: selectedProfile.accentColor ?? undefined, fontSize: 13 }}>
                                    {selectedProfile.roleTitle ?? selectedProfile.ownerLabel}
                                  </p>
                                  <span className="muted" style={{ fontSize: 12 }}>Reputation {selectedProfile.reputation}/100</span>
                                </div>
                              </div>
                              <dl>
                                <dt>Capabilities</dt><dd>{selectedProfile.capabilities.join(", ") || "None"}</dd>
                                <dt>Permissions</dt><dd>{selectedProfile.permissions.join(", ") || "None"}</dd>
                                <dt>Key fingerprint</dt><dd className="fingerprint">{selectedProfile.fingerprint}</dd>
                                {assigned.find(a => a.agentId === selectedProfile.id) && (
                                  <><dt>Selection rationale</dt><dd>{assigned.find(a => a.agentId === selectedProfile.id)?.reason}</dd></>
                                )}
                              </dl>
                            </>
                          ) : <p className="muted">No agents loaded.</p>}
                        </aside>
                      </div>

                      {run.fixtureVersion === "mission-v1" && run.artifact ? (
                        <MissionResult run={run} onQaAdded={setRun} voiceEnabled={voiceEnabled || live.enabled} />
                      ) : (
                        <>
                          {packet && <DecisionReport packet={packet} />}
                          <div className="mission-detail-grid">
                            <section className="pane">
                              <h2>{t("Mission evidence", "मिशन साक्ष्य")}</h2>
                              <MissionEvidence run={run} agents={agents} />
                            </section>
                            <section className="pane">
                              <h2>Action timeline</h2>
                              {run.events.length ? (
                                <ol className="event-list">
                                  {run.events.map(ev => (
                                    <li key={ev.id}>
                                      <span className={ev.accepted ? "success" : "danger"}>{ev.accepted ? <Check size={15} /> : <X size={15} />}</span>
                                      <div>
                                        <strong>{ev.kind.replaceAll("_", " ")}</strong>
                                        <p>{ev.reason}</p>
                                        <time>{new Date(String(ev.createdAt)).toLocaleTimeString()}</time>
                                        {ev.envelope && (
                                          <details>
                                            <summary>Signed envelope & evidence</summary>
                                            <pre>{JSON.stringify({ envelope: ev.envelope, evidence: ev.evidence }, null, 2)}</pre>
                                          </details>
                                        )}
                                      </div>
                                    </li>
                                  ))}
                                </ol>
                              ) : <p className="muted">Events appear as execution progresses.</p>}
                            </section>
                          </div>
                          <ResultTools key={run.id} run={run} />
                        </>
                      )}

                      {run.fixtureVersion === "mission-v1" && (
                        <section className="panel-card" style={{ marginTop: 18 }}>
                          <h2>Execution timeline</h2>
                          <ol className="event-list">
                            {run.events.map(ev => (
                              <li key={ev.id}>
                                <span className={ev.accepted ? "success" : "danger"}>{ev.accepted ? <Check size={15} /> : <X size={15} />}</span>
                                <div>
                                  <strong>{ev.kind.replaceAll("_", " ")}</strong>
                                  <p>{ev.reason}</p>
                                  <time>{new Date(String(ev.createdAt)).toLocaleTimeString()}</time>
                                  {ev.envelope && (
                                    <details>
                                      <summary>Cryptographic envelope</summary>
                                      <pre>{JSON.stringify({ envelope: ev.envelope, evidence: ev.evidence }, null, 2)}</pre>
                                    </details>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ol>
                          {run.discovery && (
                            <details>
                              <summary>Discovery candidate ranking & rejection rationale</summary>
                              <pre>{JSON.stringify(run.discovery, null, 2)}</pre>
                            </details>
                          )}
                        </section>
                      )}
                    </>
                  )}
                </>
              )}

              {tab === "lab" && (
                <section className="customer-panel attack-lab" aria-label="Attack Lab">
                  <div className="section-heading">
                    <div>
                      <h2>{t("Attack Lab", "सुरक्षा प्रयोगशाला")}</h2>
                      <p className="muted">
                        Reproduce impersonation, fake reviews, and bad work directly inside Meshmind using the exact production Ed25519 signature, nonce-replay, verification, and reputation policy code. Isolated synthetic fixtures ensure your workspace agents&rsquo; scores are never polluted.
                      </p>
                    </div>
                    <span className="pill-label">Isolated policy test</span>
                  </div>
                  <div className="attack-options">
                    {(Object.keys(scenarioDescriptions) as Exclude<Scenario, "normal">[]).map(scenario => (
                      <article key={scenario}>
                        <div className="attack-symbol"><FlaskConical size={22} /></div>
                        <h3>{scenarioLabels[scenario]}</h3>
                        <p>{scenarioDescriptions[scenario]}</p>
                        <button className="secondary-button" disabled={attackBusy} onClick={() => void runAttack(scenario)}>
                          {attackBusy ? "Testing…" : "Run attack test"} <ArrowUpRight size={14} />
                        </button>
                      </article>
                    ))}
                  </div>

                  {attackResult && (
                    <div className="panel-card" style={{ marginTop: 18 }}>
                      <div className="section-heading" style={{ marginBottom: 10 }}>
                        <div>
                          <span className="pill-label">{scenarioLabels[attackResult.scenario as Scenario] ?? attackResult.scenario}</span>
                          <h3 style={{ marginTop: 6 }}>Outcome: {attackResult.outcome.replaceAll("_", " ")}</h3>
                          <p className="muted" style={{ fontSize: 12 }}>Run {attackResult.runId.slice(0, 8)} · Fixture {attackResult.fixtureVersion}</p>
                        </div>
                        <span className="status-pill status-connected">Defense verified</span>
                      </div>

                      <h4 style={{ marginTop: 10, marginBottom: 6 }}>Cryptographic & policy event trace</h4>
                      <ol className="event-list">
                        {attackResult.events.map((ev, idx) => (
                          <li key={idx}>
                            <span className={ev.accepted ? "success" : "danger"}>{ev.accepted ? <Check size={14} /> : <X size={14} />}</span>
                            <div>
                              <strong>{ev.action.replaceAll("_", " ")}</strong>
                              <p>{ev.reason} {ev.agentId ? `· actor ${ev.agentId}` : "· unattributed"}</p>
                            </div>
                          </li>
                        ))}
                      </ol>

                      {attackResult.verification && (
                        <>
                          <h4 style={{ marginTop: 14, marginBottom: 6 }}>Independent verification checks</h4>
                          <ul className="result-checks">
                            {attackResult.verification.checks.map(c => (
                              <li key={c.field}>
                                {c.pass ? <Check size={14} className="success" /> : <X size={14} className="danger" />}
                                <span>{c.field}: {c.pass ? "PASS" : "FAIL"}</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}

                      <h4 style={{ marginTop: 14, marginBottom: 6 }}>Reputation impact (before → after)</h4>
                      <div className="table-wrap">
                        <table>
                          <thead><tr><th>Actor</th><th>Before</th><th>After</th><th>Delta</th></tr></thead>
                          <tbody>
                            {attackResult.reputation.map(r => (
                              <tr key={r.agentId}>
                                <td><code>{r.agentId}</code></td>
                                <td>{r.before}</td>
                                <td>{r.after}</td>
                                <td>{r.after - r.before >= 0 ? `+${r.after - r.before}` : r.after - r.before}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {tab === "data" && (
                <div className="stack-gap">
                  <section className="customer-panel">
                    <h2>{t("Data & Knowledge", "डेटा और ज्ञान")}</h2>
                    <p className="muted">Upload CSV, JSON, TXT, Markdown, or PDF files directly in Mission Control for analysis, comparison, extraction, or summarization. Data quality checks run automatically on tabular datasets.</p>
                  </section>
                  <DataQuality />
                  <ProductDataSource rows={demoRows} onRows={() => selectTab("mission")} disabled={busy || hasActive} openConnections={() => selectTab("integrations")} />
                </div>
              )}

              {tab === "integrations" && (
                <ConnectionsManager onChanged={items => setConnections(items)} />
              )}

              {tab === "decisions" && (
                <section className="customer-panel">
                  <h2>{t("Decision Inbox", "निर्णय इनबॉक्स")}</h2>
                  <p className="muted">Approve or reject pending mission plans and acknowledge failed or rejected runs.</p>
                  {!pendingDecisionCount ? (
                    <div className="empty-panel">
                      <Check size={24} />
                      <h3>{t("All caught up", "सभी निर्णय पूरे")}</h3>
                      <p>No approvals or findings waiting for your review.</p>
                    </div>
                  ) : (
                    <div className="decision-list">
                      {history.filter(item => item.approvalRequired && item.approvalState === "pending" && active(item.state)).map(item => (
                        <article key={item.id}>
                          <div>
                            <span className="pill-label">Approval pending</span>
                            <h3>{item.objective || missionLabels[item.missionType as MissionType] || "Mission"}</h3>
                            <p>{new Date(String(item.createdAt)).toLocaleString()}</p>
                          </div>
                          <div className="button-row">
                            <button className="primary-button" disabled={busy} onClick={() => void decideApproval(item.id, "approve")}>Approve</button>
                            <button className="secondary-button stop-button" disabled={busy} onClick={() => void decideApproval(item.id, "reject")}>Reject</button>
                          </div>
                        </article>
                      ))}
                      {history.filter(item => (item.state === "FAILED" || item.state === "REJECTED") && !item.reviewedAt).map(item => (
                        <article key={item.id}>
                          <div>
                            <span className="pill-label">{item.state}</span>
                            <h3>{item.objective || scenarioLabels[item.scenario as Scenario]}</h3>
                            <p>{new Date(String(item.createdAt)).toLocaleString()}</p>
                          </div>
                          <div className="button-row">
                            <button className="secondary-button" disabled={busy} onClick={() => void selectRun(item.id)}>View evidence</button>
                            <button className="primary-button" disabled={busy} onClick={() => void acknowledge(item.id)}>Acknowledge</button>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {tab === "history" && (
                <section className="customer-panel">
                  <h2>{t("Mission History", "मिशन इतिहास")}</h2>
                  <p className="muted">Private history scoped strictly to your workspace.</p>
                  <div className="filter-bar">
                    <div className="search-field">
                      <Search size={15} />
                      <input value={historyQuery} onChange={e => setHistoryQuery(e.target.value)} placeholder="Search objective or ID…" aria-label="Search mission history" />
                    </div>
                    <select aria-label="Filter history by status" value={historyStateFilter} onChange={e => setHistoryStateFilter(e.target.value)}>
                      <option value="all">All statuses</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="REJECTED">Rejected</option>
                      <option value="FAILED">Failed</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>
                  </div>
                  {filteredHistory.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr><th>Mission</th><th>Type</th><th>Mode</th><th>Status</th><th>Created</th></tr>
                        </thead>
                        <tbody>
                          {filteredHistory.map(item => (
                            <tr key={item.id}>
                              <td>
                                <button className="table-link" disabled={busy || (hasActive && item.id !== run?.id)} onClick={() => void selectRun(item.id)}>
                                  {(item.objective ?? scenarioLabels[item.scenario as Scenario]).slice(0, 56)}
                                  <small>{item.id.slice(0, 8)}</small>
                                </button>
                              </td>
                              <td>{missionLabels[item.missionType as MissionType] ?? item.missionType}</td>
                              <td>{item.mode}</td>
                              <td>{item.state}</td>
                              <td>{new Date(String(item.createdAt)).toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="empty-panel">
                      <History size={22} />
                      <p>No missions yet. Assign your first mission in Mission Control.</p>
                    </div>
                  )}
                </section>
              )}

              {tab === "saved" && (
                <SavedMissionsPanel
                  onRunSaved={item => {
                    setPrefill(item);
                    selectTab("mission");
                  }}
                />
              )}

              {tab === "privacy" && (
                <section className="customer-panel">
                  <h2>{t("Privacy & Security Center", "गोपनीयता और सुरक्षा केंद्र")}</h2>
                  <p className="muted">Inspect agent permissions, authorized connections, accessed sources, and encryption posture.</p>
                  <div className="privacy-layout">
                    <article>
                      <h3>Accessed sources & execution</h3>
                      <p>Selected mission: <code>{run?.id.slice(0, 8) ?? "none"}</code></p>
                      <ul className="result-checks">
                        {run?.events.filter(e => ["delegate", "submit_report", "verify_report", "network_delegation", "inference_started", "inference_finished"].includes(e.kind)).map(e => (
                          <li key={e.id}><ShieldCheck size={15} /><span>{e.kind.replaceAll("_", " ")} · {e.reason}</span></li>
                        ))}
                      </ul>
                      <p className="muted">Encrypted API keys, external agent tokens, and connection credentials use AES-256-GCM server-side and are never exposed to the browser or passed to any LLM.</p>
                    </article>
                    <article>
                      <h3>Agent permissions</h3>
                      {agents.map(item => (
                        <div className="privacy-agent" key={item.id}>
                          <span>{item.name} <small>{item.visibility === "network" ? "network · " : ""}{item.permissions.join(", ") || "no permissions"}</small></span>
                          <button className="compact-button" disabled={busy || hasActive} onClick={() => void toggleAgent(item.id, !item.enabled)}>
                            {item.enabled ? "Disable" : "Enable"}
                          </button>
                        </div>
                      ))}
                    </article>
                  </div>
                  <div className="button-row" style={{ marginTop: 18 }}>
                    <button className="secondary-button" onClick={() => selectTab("integrations")}>Inspect connections</button>
                    <button className="secondary-button" onClick={() => selectTab("settings")}>Manage API keys & deletion</button>
                  </div>
                </section>
              )}

              {tab === "profile" && (
                <ProfilePanel
                  profile={profile}
                  onProfileChange={next => setProfile(next)}
                  onLogout={logout}
                  onAccountDeleted={msg => {
                    setSession("guest");
                    setProfile(null);
                    setRun(null);
                    setAgents([]);
                    setNetworkAgents([]);
                    setHistory([]);
                    setConnections([]);
                    setNotice(msg);
                  }}
                />
              )}

              {tab === "settings" && (
                <SettingsPanel
                  demoMode={false}
                  onProviderChanged={() => void refreshLists()}
                />
              )}
            </div>
          </>
        )}
        {error && session === "loading" && <p className="workspace-error" role="alert">{error}</p>}
      </main>
    </>
  );
}
