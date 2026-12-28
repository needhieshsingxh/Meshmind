"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Check, Cpu, ExternalLink, FlaskConical, ShieldAlert, Trash2, X } from "lucide-react";
import { ProfilePanel, type UserProfileDto } from "./profile-panel";
import { scenarioDescriptions, scenarioLabels, type Scenario } from "@/domain/mission";
import type { runFixture } from "@/domain/fixture-run";

type ProviderOverviewItem = {
  id: string;
  name: string;
  configured: boolean;
  source: string;
  maskedKey: string | null;
  defaultModel: string | null;
  freeTierNote: string;
  docsUrl: string;
  lastStatus: string;
  requests7d: number;
  ok7d: number;
  rateLimits7d: number;
  errors7d: number;
  fallbacks7d: number;
  tokens7d: number;
};

type MemoryItem = { id: string; scope: string; key: string; value: string; enabled: boolean; updatedAt: string };
type AttackResult = ReturnType<typeof runFixture>;

export function AccountHubPanel({
  profile,
  onProfileChange,
  onLogout,
  onAccountDeleted,
  stopAllAgents,
  onStopAllChanged,
  initialSubTab = "providers",
}: {
  profile: UserProfileDto | null;
  onProfileChange: (next: UserProfileDto) => void;
  onLogout: () => void;
  onAccountDeleted: (msg: string) => void;
  stopAllAgents: boolean;
  onStopAllChanged: (stopped: boolean) => void;
  initialSubTab?: "providers" | "memory" | "security" | "profile";
}) {
  const [sub, setSub] = useState<"providers" | "memory" | "security" | "profile">(initialSubTab);
  const [providers, setProviders] = useState<ProviderOverviewItem[]>([]);
  const [freeOnlyMode, setFreeOnlyMode] = useState(true);
  const [preferredProvider, setPreferredProvider] = useState("auto");
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [providerMsg, setProviderMsg] = useState("");
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memKey, setMemKey] = useState("");
  const [memVal, setMemVal] = useState("");
  const [attackResult, setAttackResult] = useState<AttackResult | null>(null);
  const [busy, setBusy] = useState(false);

  const loadProviders = useCallback(async () => {
    const res = await fetch("/api/providers", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setProviders(data.providers ?? []);
    setFreeOnlyMode(Boolean(data.freeOnlyMode));
    setPreferredProvider(data.preferredProvider ?? "auto");
  }, []);

  const loadMemory = useCallback(async () => {
    const res = await fetch("/api/memory", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setMemories(data.memories ?? []);
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/providers", { cache: "no-store", signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data || ctrl.signal.aborted) return;
        setProviders(data.providers ?? []);
        setFreeOnlyMode(Boolean(data.freeOnlyMode));
        setPreferredProvider(data.preferredProvider ?? "auto");
      })
      .catch(() => undefined);
    fetch("/api/memory", { cache: "no-store", signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data || ctrl.signal.aborted) return;
        setMemories(data.memories ?? []);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, []);

  async function saveKey(provider: string) {
    const apiKey = (keyInputs[provider] ?? "").trim();
    if (apiKey.length < 10) return;
    setBusy(true);
    const res = await fetch("/api/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", provider, apiKey }),
    });
    const data = await res.json();
    setBusy(false);
    if (res.ok) {
      setKeyInputs(p => ({ ...p, [provider]: "" }));
      setProviderMsg(`Saved encrypted ${provider} key (${data.saved?.maskedKey}).`);
      void loadProviders();
    } else {
      setProviderMsg(String(data.error ?? "Failed to save key."));
    }
  }

  async function testProvider(provider: string) {
    setBusy(true);
    const res = await fetch("/api/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test", provider }),
    });
    const data = await res.json();
    setBusy(false);
    setProviderMsg(`${provider}: ${data.ok ? "OK — " : "Error — "}${data.detail}`);
    void loadProviders();
  }

  async function deleteKey(provider: string) {
    await fetch("/api/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", provider }),
    });
    void loadProviders();
  }

  async function toggleFreeOnly(next: boolean) {
    setFreeOnlyMode(next);
    await fetch("/api/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preferences", freeOnlyMode: next, preferredProvider }),
    });
  }

  async function saveMemory() {
    if (!memKey.trim() || !memVal.trim()) return;
    const res = await fetch("/api/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "shared", key: memKey.trim(), value: memVal.trim() }),
    });
    if (res.ok) {
      setMemKey("");
      setMemVal("");
      void loadMemory();
    }
  }

  async function deleteMemory(id?: string) {
    await fetch(id ? `/api/memory?id=${id}` : "/api/memory", { method: "DELETE" });
    void loadMemory();
  }

  async function setGlobalStop(stopped: boolean) {
    setBusy(true);
    const res = await fetch("/api/agents/stop-all", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stopped }),
    });
    setBusy(false);
    if (res.ok) {
      const data = await res.json();
      onStopAllChanged(Boolean(data.stopAllAgents));
      setProviderMsg(stopped ? `All agents stopped (${data.cancelledRuns} active run(s) cancelled).` : "Agent execution re-enabled.");
    }
  }

  async function runAttack(scenario: Exclude<Scenario, "normal">) {
    setBusy(true);
    const res = await fetch("/api/security/attack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario }),
    });
    setBusy(false);
    if (res.ok) {
      const data = await res.json();
      setAttackResult(data.attack);
    }
  }

  return (
    <section className="customer-panel">
      <div className="entry-tabs" style={{ marginBottom: 18 }}>
        <button type="button" className={sub === "providers" ? "active-entry" : ""} onClick={() => setSub("providers")}><Cpu size={13} /> AI Providers & Usage</button>
        <button type="button" className={sub === "memory" ? "active-entry" : ""} onClick={() => setSub("memory")}>Memory</button>
        <button type="button" className={sub === "security" ? "active-entry" : ""} onClick={() => setSub("security")}><ShieldAlert size={13} /> Security & Attack Lab</button>
        <button type="button" className={sub === "profile" ? "active-entry" : ""} onClick={() => setSub("profile")}>Profile</button>
      </div>

      {providerMsg && <p className="form-feedback" role="status">{providerMsg}</p>}

      {sub === "providers" && (
        <div>
          <div className="panel-card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
            <label className="inline-check">
              <input type="checkbox" checked={freeOnlyMode} onChange={e => void toggleFreeOnly(e.target.checked)} />
              <span><strong>Free-Only Mode</strong> (never route to paid endpoints automatically)</span>
            </label>
            <select
              value={preferredProvider}
              aria-label="Preferred provider"
              onChange={async e => {
                setPreferredProvider(e.target.value);
                await fetch("/api/providers", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "preferences", preferredProvider: e.target.value }),
                });
              }}
            >
              <option value="auto">Auto-route (recommended)</option>
              {providers.filter(p => p.id !== "tavily").map(p => <option key={p.id} value={p.id}>Prefer {p.name}</option>)}
            </select>
          </div>

          <div className="directory-grid">
            {providers.map(p => (
              <article key={p.id} className="agent-card">
                <div className="directory-head">
                  <div>
                    <h3>{p.name}</h3>
                    <small className="muted">{p.source === "user" ? `BYOK (${p.maskedKey})` : p.source === "platform" ? "Platform key configured" : "Not configured"}</small>
                  </div>
                  <span className={p.configured ? "status-pill status-connected" : "status-pill status-disconnected"}>
                    {p.lastStatus}
                  </span>
                </div>
                <p className="muted" style={{ fontSize: 12 }}>{p.freeTierNote}</p>
                <div className="mm2-stats-row">
                  <span>Req <b>{p.requests7d}</b></span>
                  <span>OK <b>{p.ok7d}</b></span>
                  <span>429 <b>{p.rateLimits7d}</b></span>
                  <span>Fallback <b>{p.fallbacks7d}</b></span>
                  <span>Tokens <b>{p.tokens7d}</b></span>
                </div>
                <div className="mm2-key-row">
                  <input
                    type="password"
                    value={keyInputs[p.id] ?? ""}
                    onChange={e => setKeyInputs(k => ({ ...k, [p.id]: e.target.value }))}
                    placeholder={p.id === "cloudflare" ? "accountId:apiToken (optional)" : "Personal API key (optional)"}
                    aria-label={`${p.name} API key`}
                  />
                  <button type="button" className="secondary-button" disabled={busy || (keyInputs[p.id] ?? "").length < 10} onClick={() => void saveKey(p.id)}>Save</button>
                </div>
                <div className="button-row" style={{ gap: 6 }}>
                  <button type="button" className="compact-button" disabled={busy || !p.configured} onClick={() => void testProvider(p.id)}>Test</button>
                  {p.source === "user" && <button type="button" className="compact-button stop-button" onClick={() => void deleteKey(p.id)}>Remove key</button>}
                  <a href={p.docsUrl} target="_blank" rel="noopener noreferrer" className="text-link" style={{ fontSize: 12 }}>Docs <ExternalLink size={11} /></a>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {sub === "memory" && (
        <div>
          <p className="muted" style={{ marginBottom: 12 }}>Private workspace memory is never shown on public agent profiles or the Network Feed.</p>
          <div className="panel-card" style={{ display: "grid", gap: 8, marginBottom: 14 }}>
            <input value={memKey} onChange={e => setMemKey(e.target.value)} placeholder="Memory key (e.g. target_audience)" />
            <textarea rows={2} value={memVal} onChange={e => setMemVal(e.target.value)} placeholder="Context value agents should remember…" />
            <div className="button-row">
              <button type="button" className="primary-button" onClick={() => void saveMemory()}>Save memory</button>
              <button type="button" className="secondary-button stop-button" onClick={() => void deleteMemory()}>Clear all memory</button>
            </div>
          </div>
          {memories.map(m => (
            <div key={m.id} className="panel-card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <div>
                <strong>{m.key}</strong> <span className="pill-label">{m.scope}</span>
                <p className="muted" style={{ fontSize: 13 }}>{m.value}</p>
              </div>
              <button type="button" className="mm2-icon-btn" aria-label="Delete memory" onClick={() => void deleteMemory(m.id)}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}

      {sub === "security" && (
        <div>
          <div className="panel-card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
            <div>
              <strong>Global Stop All Agents</strong>
              <p className="muted" style={{ fontSize: 13 }}>Cancels active runs, clears leases, and blocks new autonomous execution until re-enabled.</p>
            </div>
            <button
              type="button"
              className={stopAllAgents ? "primary-button" : "secondary-button stop-button"}
              disabled={busy}
              onClick={() => void setGlobalStop(!stopAllAgents)}
            >
              {stopAllAgents ? "Re-enable agents" : "Stop All Agents"}
            </button>
          </div>

          <h3>Isolated Attack Lab</h3>
          <p className="muted" style={{ marginBottom: 12 }}>Reproduce all three hackathon security attacks against exact production Ed25519 signature, replay-nonce, verification, and reputation code.</p>
          <div className="attack-options">
            {(Object.keys(scenarioDescriptions) as Exclude<Scenario, "normal">[]).map(sc => (
              <article key={sc}>
                <div className="attack-symbol"><FlaskConical size={20} /></div>
                <h3>{scenarioLabels[sc]}</h3>
                <p>{scenarioDescriptions[sc]}</p>
                <button type="button" className="secondary-button" disabled={busy} onClick={() => void runAttack(sc)}>
                  Run attack test <ArrowUpRight size={14} />
                </button>
              </article>
            ))}
          </div>
          {attackResult && (
            <div className="panel-card" style={{ marginTop: 16 }}>
              <div className="section-heading" style={{ marginBottom: 8 }}>
                <h3>Outcome: {attackResult.outcome.replaceAll("_", " ")}</h3>
                <span className="status-pill status-connected">Defense verified</span>
              </div>
              <ol className="event-list">
                {attackResult.events.map((ev, i) => (
                  <li key={i}>
                    <span className={ev.accepted ? "success" : "danger"}>{ev.accepted ? <Check size={14} /> : <X size={14} />}</span>
                    <div><strong>{ev.action}</strong><p>{ev.reason}</p></div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {sub === "profile" && (
        <ProfilePanel
          profile={profile}
          onProfileChange={onProfileChange}
          onLogout={onLogout}
          onAccountDeleted={onAccountDeleted}
        />
      )}
    </section>
  );
}
