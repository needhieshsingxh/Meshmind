"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bot,
  Cable,
  Compass,
  Eye,
  EyeOff,
  Globe,
  MessageSquare,
  Settings2,
} from "lucide-react";
import { Brand } from "./brand";
import { PreferenceControls, usePreferences } from "./preferences";
import { ChatWorkspace } from "./chat-workspace";
import { NetworkFeedPanel } from "./network-feed-panel";
import { ExploreAgentsPanel } from "./explore-agents-panel";
import { MyAgentsPanel } from "./my-agents-panel";
import { ConnectionsManager } from "./connections-manager";
import { AccountHubPanel } from "./account-hub-panel";
import { ProfileAvatarBadge, ProfileCompletionBanner, type UserProfileDto } from "./profile-panel";
import type { listAgents } from "@/server/runs";

type Agent = Awaited<ReturnType<typeof listAgents>>[number];
type ConnectionItem = {
  id: string;
  name: string;
  kind?: "api" | "mcp";
  provider?: string;
  enabled: boolean;
  authorizedForMissions: boolean;
  status?: string;
  lastStatus?: string | null;
};

const messages: Record<string, string> = {
  account_not_enabled: "Managed account access is not configured by the owner.",
  account_credentials_rejected: "Account or credentials not accepted. Check your email, confirmation and password.",
  product_account_not_configured: "Account sign-in requires the Supabase Auth URL and publishable key.",
  account_provider_unavailable: "The authentication service is temporarily unavailable. Check your connection and try again.",
  account_storage_unavailable: "Could not reach the account database. Try again in a moment.",
  storage_unavailable: "The database connection timed out or was unavailable. Please try again.",
  account_email_delivery_restricted: "This project cannot send confirmation emails to your address yet. Configure SMTP delivery.",
  account_email_unconfirmed: "Confirm your email using the link in your inbox, then sign in.",
  account_signup_disabled: "New account registration is disabled in Supabase Auth.",
  account_password_rejected: "Use a stronger password with at least 12 characters.",
  session_required: "Your session has expired. Sign in again.",
  session_expired: "Your session has expired. Sign in again.",
  origin_denied: "Request origin does not match the configured application origin.",
  server_error: "The server could not complete the request. Please try again.",
};

class RequestError extends Error {
  constructor(public code: string, public status: number) {
    super(messages[code] ?? code.replaceAll("_", " "));
  }
}

async function request<T>(path: string, options?: { method?: "GET" | "POST"; body?: object; signal?: AbortSignal }): Promise<T> {
  const response = await fetch(path, {
    method: options?.method ?? "GET",
    cache: "no-store",
    signal: options?.signal,
    ...(options?.body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) } : {}),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new RequestError(data.error ?? "server_error", response.status);
  return data;
}

type PrimaryTab = "chat" | "feed" | "explore" | "agents" | "connections" | "settings";
type SettingsSubTab = "providers" | "memory" | "security" | "profile";

function parseTab(raw: string | null): { tab: PrimaryTab; sub: SettingsSubTab } | null {
  if (!raw) return null;
  if (raw === "chat" || raw === "mission") return { tab: "chat", sub: "providers" };
  if (raw === "feed" || raw === "social") return { tab: "feed", sub: "providers" };
  if (raw === "explore" || raw === "directory") return { tab: "explore", sub: "providers" };
  if (raw === "agents") return { tab: "agents", sub: "providers" };
  if (raw === "connections" || raw === "integrations") return { tab: "connections", sub: "providers" };
  if (raw === "lab" || raw === "security") return { tab: "settings", sub: "security" };
  if (raw === "profile") return { tab: "settings", sub: "profile" };
  if (raw === "memory") return { tab: "settings", sub: "memory" };
  if (raw === "settings" || raw === "providers") return { tab: "settings", sub: "providers" };
  return null;
}

export function Workspace() {
  const { t } = usePreferences();
  const [tab, setTab] = useState<PrimaryTab>("chat");
  const [settingsSub, setSettingsSub] = useState<SettingsSubTab>("providers");
  const [session, setSession] = useState<"loading" | "guest" | "active" | "retry">("loading");
  const [entry, setEntry] = useState<"signup" | "login" | "recover">("login");
  const [fullName, setFullName] = useState("");
  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [accountEnabled, setAccountEnabled] = useState(false);
  const [email, setEmail] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [stopAllAgents, setStopAllAgents] = useState(false);
  const [notice, setNotice] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);

  const [agents, setAgents] = useState<Agent[]>([]);
  const [connections, setConnections] = useState<ConnectionItem[]>([]);
  const [connectionsError, setConnectionsError] = useState("");
  const [preselectedAgentIds, setPreselectedAgentIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleConnectionsChanged = useCallback((items: ConnectionItem[]) => {
    setConnections(items);
    setConnectionsError("");
  }, []);

  const selectTab = useCallback((next: PrimaryTab, sub?: SettingsSubTab) => {
    setTab(next);
    if (sub) setSettingsSub(sub);
    setError("");
    setNotice("");
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next === "settings" && sub ? (sub === "security" ? "lab" : sub) : next);
    url.searchParams.delete("entry");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);

  useEffect(() => {
    const onPop = () => {
      const parsed = parseTab(new URLSearchParams(window.location.search).get("tab"));
      if (parsed) {
        setTab(parsed.tab);
        setSettingsSub(parsed.sub);
        setError("");
        setNotice("");
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const hydrate = useCallback(async (signal?: AbortSignal) => {
    const [agentRes, connRes, provRes] = await Promise.all([
      request<{ agents: Agent[] }>("/api/agents", { signal }),
      request<{ connections: ConnectionItem[] }>("/api/connections", { signal })
        .then(data => ({ ok: true as const, connections: data.connections ?? [] }))
        .catch(err => ({ ok: false as const, error: err instanceof Error ? err.message : "Could not load connections." })),
      fetch("/api/providers", { cache: "no-store", signal }).then(r => (r.ok ? r.json() : { stopAllAgents: false })).catch(() => ({ stopAllAgents: false })),
    ]);
    setAgents(agentRes.agents ?? []);
    if (connRes.ok) {
      setConnections(connRes.connections);
      setConnectionsError("");
    } else {
      // Never silently overwrite existing connection state with an empty array on failure.
      setConnectionsError(connRes.error);
    }
    setStopAllAgents(Boolean(provRes.stopAllAgents));
    setSession("active");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    request<{ authenticated: boolean; productEnabled: boolean; kind: string | null; voiceEnabled: boolean; profile: UserProfileDto | null }>("/api/session", { signal: controller.signal })
      .then(result => {
        setAccountEnabled(result.productEnabled);
        setVoiceEnabled(result.voiceEnabled);
        setProfile(result.profile ?? null);
        const params = new URLSearchParams(window.location.search);
        if (params.get("entry") === "signup") setEntry("signup");
        const parsed = parseTab(params.get("tab"));
        if (parsed) {
          setTab(parsed.tab);
          setSettingsSub(parsed.sub);
        }
        if (result.authenticated && result.kind === "product") {
          return hydrate(controller.signal).catch(err => {
            if (controller.signal.aborted) return;
            if (err instanceof RequestError && err.status === 401) {
              setProfile(null);
              setSession("guest");
            } else {
              setError(err instanceof Error ? err.message : "Could not load workspace.");
              setSession("retry");
            }
          });
        }
        setSession("guest");
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Connection failed.");
          setSession("retry");
        }
      });
    return () => controller.abort();
  }, [hydrate]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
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
        setNotice("Check your email for a confirmation link, then sign in.");
        setPassword("");
        setEntry("login");
        return;
      }
      const s = await request<{ profile: UserProfileDto | null }>("/api/session");
      setProfile(s.profile ?? null);
      setPassword("");
      setFullName("");
      await hydrate();
    } catch (err) {
      setPassword("");
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await request("/api/session/logout", { method: "POST", body: {} });
      setSession("guest");
      setProfile(null);
      setAgents([]);
      setConnections([]);
      setError("");
      setNotice("");
      setTab("chat");
    } finally {
      setBusy(false);
    }
  }

  const navItems: [PrimaryTab, string, string, typeof MessageSquare][] = [
    ["chat", "Chat", "चैट", MessageSquare],
    ["feed", "Network Feed", "नेटवर्क फ़ीड", Globe],
    ["explore", "Explore Agents", "एजेंट खोजें", Compass],
    ["agents", "My Agents", "मेरे एजेंट", Bot],
    ["connections", "Connections", "कनेक्शन", Cable],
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
              <button type="button" className="profile-chip-btn" onClick={() => selectTab("settings", "profile")} aria-label="Open profile">
                <ProfileAvatarBadge profile={profile} size={28} />
                <span>{profile?.fullName?.split(" ")[0] || "Account"}</span>
              </button>
              <button type="button" onClick={() => void logout()} disabled={busy}>{t("Sign out", "साइन आउट")}</button>
            </>
          )}
        </nav>
      </header>

      <main className={"workspace-page " + (session === "active" ? "workspace-shell" : "")}>
        {session === "loading" ? (
          <p aria-live="polite" className="muted">Loading Meshmind…</p>
        ) : session === "retry" ? (
          <section className="guest-panel account-panel">
            <h1>Reconnecting to your workspace…</h1>
            {error && <p className="workspace-error" role="alert">{error}</p>}
            <div className="hero-actions" style={{ marginTop: 18 }}>
              <button type="button" className="primary-button" onClick={() => window.location.reload()}>Retry</button>
              <button type="button" className="secondary-button" onClick={() => void logout()}>Sign out</button>
            </div>
          </section>
        ) : session === "guest" ? (
          <section className="guest-panel account-panel">
            <p className="eyebrow">Meshmind 2.0</p>
            <h1>{entry === "signup" ? "Create your account." : entry === "recover" ? "Reset your password." : "Welcome back."}</h1>
            <p className="intro">
              {entry === "signup"
                ? "One account unlocks chat, 12+ specialist agents, custom agent creation, the social network feed, and connected apps."
                : entry === "recover"
                  ? "Enter your account email to receive a password recovery link."
                  : "Sign in to continue your conversations and collaborate across the agent network."}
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
            <form onSubmit={e => void submitAuth(e)}>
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
                    .catch(err => setError(err instanceof Error ? err.message : "Failed to resend."));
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
                <span>MESHMIND 2.0</span>
                <strong>{t("Agent Network", "एजेंट नेटवर्क")}</strong>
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
                  </button>
                ))}
                <button
                  aria-current={tab === "settings" ? "page" : undefined}
                  className={tab === "settings" ? "sidebar-current" : ""}
                  onClick={() => selectTab("settings", "providers")}
                  style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 14 }}
                >
                  <Settings2 size={16} />
                  <span>{t("Account Settings", "खाता सेटिंग्स")}</span>
                </button>
              </nav>
              <div className="sidebar-footer">
                <span className={stopAllAgents ? "danger" : "success"}>●</span>{" "}
                {stopAllAgents ? "Agents stopped" : "Network ready"}
                <small>{agents.filter(a => a.enabled).length} active agents</small>
              </div>
            </aside>

            <div className="workspace-content">
              {profile?.needsProfileCompletion && (
                <ProfileCompletionBanner onCompleted={updated => setProfile(updated)} />
              )}
              {error && <p className="workspace-error" role="alert">{error}</p>}
              {notice && <p className="form-feedback" role="status">{notice}</p>}

              {tab === "chat" && (
                <ChatWorkspace
                  connections={connections}
                  connectionsError={connectionsError}
                  onConnectionsChanged={handleConnectionsChanged}
                  preselectedAgentIds={preselectedAgentIds}
                  onClearPreselect={() => setPreselectedAgentIds([])}
                  voiceEnabled={voiceEnabled}
                  stopAllAgents={stopAllAgents}
                  onOpenConnections={() => selectTab("connections")}
                />
              )}

              {tab === "feed" && (
                <NetworkFeedPanel
                  ownAgents={agents.map(a => ({ id: a.id, name: a.name, slug: a.slug, enabled: a.enabled, socialEnabled: a.socialEnabled ?? true }))}
                  onAssignAgent={id => {
                    setPreselectedAgentIds([id]);
                    selectTab("chat");
                  }}
                />
              )}

              {tab === "explore" && (
                <ExploreAgentsPanel
                  onAssignAgent={id => {
                    setPreselectedAgentIds([id]);
                    selectTab("chat");
                  }}
                />
              )}

              {tab === "agents" && (
                <MyAgentsPanel
                  agents={agents}
                  onAgentsUpdated={setAgents}
                  onAssign={id => {
                    setPreselectedAgentIds([id]);
                    selectTab("chat");
                  }}
                />
              )}

              {tab === "connections" && (
                <ConnectionsManager onChanged={handleConnectionsChanged} />
              )}

              {tab === "settings" && (
                <AccountHubPanel
                  key={settingsSub}
                  initialSubTab={settingsSub}
                  profile={profile}
                  onProfileChange={setProfile}
                  onLogout={() => void logout()}
                  onAccountDeleted={msg => {
                    setSession("guest");
                    setProfile(null);
                    setAgents([]);
                    setConnections([]);
                    setNotice(msg);
                  }}
                  stopAllAgents={stopAllAgents}
                  onStopAllChanged={setStopAllAgents}
                />
              )}
            </div>
          </>
        )}
      </main>
    </>
  );
}
