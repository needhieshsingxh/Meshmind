"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus, Search, ShieldCheck, X } from "lucide-react";
import { ALL_CAPABILITIES, ALL_PERMISSIONS, AGENT_ACCENTS, type Capability, type Permission } from "@/domain/discovery";
import { AgentAvatar } from "./agent-avatar";
import { usePreferences } from "./preferences";
import type { listAgents } from "@/server/runs";

type Agent = Awaited<ReturnType<typeof listAgents>>[number];

export function AgentNetworkPanel({
  agents,
  disabled,
  demoMode,
  onToggle,
  onAgentsUpdated,
}: {
  agents: Agent[];
  disabled: boolean;
  demoMode: boolean;
  onToggle: (id: string, enabled: boolean) => void;
  onAgentsUpdated: (agents: Agent[]) => void;
}) {
  const { t } = usePreferences();
  const [query, setQuery] = useState("");
  const [capFilter, setCapFilter] = useState("all");
  const [minRep, setMinRep] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [name, setName] = useState("");
  const [roleTitle, setRoleTitle] = useState("Custom Specialist");
  const [description, setDescription] = useState("");
  const [accentColor, setAccentColor] = useState("#47B5B8");
  const [caps, setCaps] = useState<Capability[]>(["analyze", "summarize"]);
  const [perms, setPerms] = useState<Permission[]>(["data:analyze", "doc:read"]);

  useEffect(() => {
    if (!showCreate) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShowCreate(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showCreate]);

  const hasOrbit = agents.some(a => a.slug === "orbit");

  const filtered = agents.filter(agent => {
    const matchesQuery = `${agent.name} ${agent.roleTitle ?? ""} ${agent.ownerLabel} ${agent.capabilities.join(" ")}`
      .toLowerCase()
      .includes(query.toLowerCase());
    const matchesCap = capFilter === "all" || agent.capabilities.includes(capFilter as Capability);
    const matchesRep = agent.reputation >= minRep;
    return matchesQuery && matchesCap && matchesRep;
  });

  async function addOrbit() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preset: "orbit" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Failed").replaceAll("_", " "));
      onAgentsUpdated(data.agents);
      setNotice("Orbit (Integrations Specialist) provisioned with a fresh Ed25519 identity.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add Orbit.");
    } finally {
      setBusy(false);
    }
  }

  async function createAgent(e: FormEvent) {
    e.preventDefault();
    if (!caps.length || !perms.length) {
      setError("Select at least one capability and one permission.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, roleTitle, description, accentColor, capabilities: caps, permissions: perms }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Failed").replaceAll("_", " "));
      onAgentsUpdated(data.agents);
      setName("");
      setDescription("");
      setShowCreate(false);
      setNotice("Custom agent created with its own Ed25519 keypair and initial reputation of 50/100.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create agent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="customer-panel">
      <div className="section-heading">
        <div>
          <h2>{t("Agent Network", "एजेंट नेटवर्क")}</h2>
          <p className="muted">
            Unified ceramic-and-graphite Meshmind robots with independent Ed25519 keys, capability scopes, and earned reputation.
          </p>
        </div>
        {!demoMode && (
          <div className="agent-header-actions">
            {!hasOrbit && (
              <button type="button" className="secondary-button" disabled={busy || disabled} onClick={() => void addOrbit()}>
                <Plus size={15} /> Add Orbit
              </button>
            )}
            <button type="button" className="primary-button" disabled={busy || disabled} onClick={() => { setError(""); setShowCreate(true); }}>
              <Plus size={15} /> Create agent
            </button>
          </div>
        )}
      </div>

      {error && !showCreate && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      {showCreate && (
        <div className="mm-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="create-agent-title" onClick={e => { if (e.target === e.currentTarget) setShowCreate(false); }}>
          <div className="mm-modal">
            <div className="mm-modal-head">
              <div>
                <h3 id="create-agent-title">Create custom agent</h3>
                <p>Reputation (50/100) and Ed25519 signing identity are assigned server-side.</p>
              </div>
              <button type="button" className="icon-button" aria-label="Close modal" onClick={() => setShowCreate(false)}>
                <X size={16} />
              </button>
            </div>
            {error && <p className="workspace-error" role="alert" style={{ marginTop: 0, marginBottom: 12 }}>{error}</p>}
            <form className="connector-form" onSubmit={createAgent}>
              <div className="form-grid-2">
                <div>
                  <label htmlFor="ag-name">Agent name</label>
                  <input id="ag-name" required minLength={2} maxLength={48} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Vega" />
                </div>
                <div>
                  <label htmlFor="ag-role">Role title</label>
                  <input id="ag-role" required minLength={2} maxLength={48} value={roleTitle} onChange={e => setRoleTitle(e.target.value)} />
                </div>
              </div>
              <label htmlFor="ag-desc">Description</label>
              <input id="ag-desc" maxLength={240} value={description} onChange={e => setDescription(e.target.value)} placeholder="Describe what missions this agent specializes in" />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
                <div>
                  <span style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>Accent lighting color</span>
                  <div className="swatch-row">
                    {Object.values(AGENT_ACCENTS).slice(0, 6).map(hex => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Select accent ${hex}`}
                        className={`swatch ${accentColor === hex ? "swatch-active" : ""}`}
                        style={{ background: hex }}
                        onClick={() => setAccentColor(hex)}
                      />
                    ))}
                  </div>
                </div>
                <AgentAvatar identity={name || "custom"} name={name || "Preview"} capabilities={caps} accentColor={accentColor} size="md" state="idle" />
              </div>
              <fieldset className="perm-fieldset">
                <legend>Capabilities</legend>
                <div className="chip-checks">
                  {ALL_CAPABILITIES.map(cap => (
                    <label key={cap} className="inline-check">
                      <input type="checkbox" checked={caps.includes(cap)} onChange={() => setCaps(p => p.includes(cap) ? p.filter(x => x !== cap) : [...p, cap])} />
                      <span>{cap}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="perm-fieldset">
                <legend>Permissions (read-only boundaries)</legend>
                <div className="chip-checks">
                  {ALL_PERMISSIONS.map(perm => (
                    <label key={perm} className="inline-check">
                      <input type="checkbox" checked={perms.includes(perm)} onChange={() => setPerms(p => p.includes(perm) ? p.filter(x => x !== perm) : [...p, perm])} />
                      <span>{perm}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="button-row" style={{ justifyContent: "flex-end", marginTop: 6 }}>
                <button type="button" className="secondary-button" onClick={() => setShowCreate(false)}>Cancel</button>
                <button className="primary-button" type="submit" disabled={busy}>Register agent identity</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="filter-bar">
        <div className="search-field">
          <Search size={15} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t("Search agents", "एजेंट खोजें")} aria-label="Search agents" />
        </div>
        <select aria-label="Filter by capability" value={capFilter} onChange={e => setCapFilter(e.target.value)}>
          <option value="all">All capabilities</option>
          {ALL_CAPABILITIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Filter by minimum reputation" value={minRep} onChange={e => setMinRep(Number(e.target.value))}>
          <option value={0}>Any reputation</option>
          <option value={50}>50+ reputation</option>
          <option value={60}>60+ reputation</option>
        </select>
      </div>

      <div className="directory-grid">
        {filtered.map(agent => (
          <article key={agent.id} className="agent-card">
            <div className="directory-head">
              <AgentAvatar
                identity={agent.slug}
                name={agent.name}
                capabilities={agent.capabilities}
                accentColor={agent.accentColor}
                size="md"
                state={agent.enabled ? "idle" : "failed"}
              />
              <div>
                <h3>{agent.name}</h3>
                <p style={{ color: agent.accentColor ?? undefined }}>{agent.roleTitle ?? agent.ownerLabel}</p>
                <small className="muted">{agent.ownerLabel}{agent.isCustom ? " · Custom" : ""}</small>
              </div>
              <span className={agent.enabled ? "status-pill status-connected" : "status-pill status-disconnected"}>
                {agent.enabled ? "Enabled" : "Disabled"}
              </span>
            </div>
            {agent.description && <p className="agent-desc">{agent.description}</p>}
            <div className="reputation-track">
              <span><ShieldCheck size={12} aria-hidden="true" /> Verified reputation</span>
              <strong>{agent.reputation}/100</strong>
              <i><b style={{ width: agent.reputation + "%", background: agent.accentColor ?? undefined }} /></i>
            </div>
            <p><strong>Capabilities:</strong> {agent.capabilities.join(", ") || "None"}</p>
            <p><strong>Permissions:</strong> {agent.permissions.join(", ") || "None"}</p>
            <details>
              <summary>Public key fingerprint</summary>
              <code className="fingerprint">{agent.fingerprint}</code>
            </details>
            <button type="button" className="secondary-button" disabled={disabled} onClick={() => onToggle(agent.id, !agent.enabled)}>
              {agent.enabled ? t("Disable agent", "एजेंट बंद करें") : t("Enable agent", "एजेंट चालू करें")}
            </button>
          </article>
        ))}
      </div>
      {!filtered.length && <p className="muted">No matching agents found.</p>}
    </section>
  );
}
