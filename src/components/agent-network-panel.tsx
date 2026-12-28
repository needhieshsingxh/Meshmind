"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Globe, Lock, Pencil, Plus, Search, Server, ShieldCheck, Sparkles, X } from "lucide-react";
import { ALL_CAPABILITIES, ALL_PERMISSIONS, AGENT_ACCENTS, type Capability, type Permission } from "@/domain/discovery";
import { SUPPORTED_GROQ_MODELS } from "@/domain/groq-tools";
import { AgentAvatar } from "./agent-avatar";
import { usePreferences } from "./preferences";
import type { listAgents, listNetworkAgents } from "@/server/runs";

type Agent = Awaited<ReturnType<typeof listAgents>>[number];
export type NetworkAgent = Awaited<ReturnType<typeof listNetworkAgents>>[number];

export function AgentNetworkPanel({
  agents,
  networkAgents,
  disabled,
  onToggle,
  onAgentsUpdated,
  onRefreshNetwork,
  onAssignWithAgent,
}: {
  agents: Agent[];
  networkAgents: NetworkAgent[];
  disabled: boolean;
  onToggle: (id: string, enabled: boolean) => void;
  onAgentsUpdated: (agents: Agent[]) => void;
  onRefreshNetwork: () => void;
  onAssignWithAgent: (agentId?: string) => void;
}) {
  const { t } = usePreferences();
  const [query, setQuery] = useState("");
  const [capFilter, setCapFilter] = useState("all");
  const [visFilter, setVisFilter] = useState<"all" | "private" | "network">("all");
  const [minRep, setMinRep] = useState(0);
  const [editing, setEditing] = useState<Agent | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [name, setName] = useState("");
  const [roleTitle, setRoleTitle] = useState("Custom Specialist");
  const [description, setDescription] = useState("");
  const [accentColor, setAccentColor] = useState("#47B5B8");
  const [visibility, setVisibility] = useState<"private" | "network">("network");
  const [model, setModel] = useState<string>(SUPPORTED_GROQ_MODELS[0].id);
  const [instructions, setInstructions] = useState("");
  const [externalEndpoint, setExternalEndpoint] = useState("");
  const [externalAuthToken, setExternalAuthToken] = useState("");
  const [caps, setCaps] = useState<Capability[]>(["analyze", "summarize"]);
  const [perms, setPerms] = useState<Permission[]>(["data:analyze", "doc:read"]);

  useEffect(() => {
    if (!showCreate && !editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowCreate(false);
        setEditing(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showCreate, editing]);

  const hasOrbit = agents.some(a => a.slug === "orbit");

  function openCreate() {
    setEditing(null);
    setName("");
    setRoleTitle("Custom Specialist");
    setDescription("");
    setAccentColor("#47B5B8");
    setVisibility("network");
    setModel(SUPPORTED_GROQ_MODELS[0].id);
    setInstructions("");
    setExternalEndpoint("");
    setExternalAuthToken("");
    setCaps(["analyze", "summarize"]);
    setPerms(["data:analyze", "doc:read"]);
    setError("");
    setShowCreate(true);
  }

  function openEdit(agent: Agent) {
    setEditing(agent);
    setName(agent.name);
    setRoleTitle(agent.roleTitle ?? "Agent");
    setDescription(agent.description ?? "");
    setAccentColor(agent.accentColor ?? "#47B5B8");
    setVisibility(agent.visibility);
    setModel(agent.model ?? SUPPORTED_GROQ_MODELS[0].id);
    setInstructions(agent.instructions ?? "");
    setExternalEndpoint(agent.externalEndpoint ?? "");
    setExternalAuthToken("");
    setCaps([...agent.capabilities]);
    setPerms([...agent.permissions]);
    setError("");
    setShowCreate(true);
  }

  const matches = (agent: { name: string; roleTitle?: string | null; ownerLabel: string; capabilities: readonly string[]; reputation: number; visibility: "private" | "network" }) => {
    const qOk = `${agent.name} ${agent.roleTitle ?? ""} ${agent.ownerLabel} ${agent.capabilities.join(" ")}`.toLowerCase().includes(query.toLowerCase());
    const cOk = capFilter === "all" || agent.capabilities.includes(capFilter);
    const vOk = visFilter === "all" || agent.visibility === visFilter;
    return qOk && cOk && vOk && agent.reputation >= minRep;
  };

  const filteredOwn = agents.filter(matches);
  const filteredNetwork = networkAgents.filter(matches);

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
      onRefreshNetwork();
      setNotice("Orbit (Integrations Specialist) provisioned with a fresh Ed25519 identity.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add Orbit.");
    } finally {
      setBusy(false);
    }
  }

  async function submitAgent(e: FormEvent) {
    e.preventDefault();
    if (!caps.length || !perms.length) {
      setError("Select at least one capability and one permission.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload: Record<string, unknown> = {
        visibility,
        model: model || null,
        instructions: instructions.trim() || null,
        externalEndpoint: externalEndpoint.trim() || null,
        ...(externalAuthToken.trim() ? { externalAuthToken: externalAuthToken.trim() } : {}),
      };
      if (!editing || editing.isCustom) {
        payload.name = name.trim();
        payload.roleTitle = roleTitle.trim();
        payload.description = description.trim();
        payload.accentColor = accentColor;
        payload.capabilities = caps;
        payload.permissions = perms;
      }
      const res = await fetch(editing ? `/api/agents/${editing.id}` : "/api/agents", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? payload : {
          name: name.trim(),
          roleTitle: roleTitle.trim(),
          description: description.trim(),
          accentColor,
          visibility,
          model,
          ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
          ...(externalEndpoint.trim() ? { externalEndpoint: externalEndpoint.trim() } : {}),
          ...(externalAuthToken.trim() ? { externalAuthToken: externalAuthToken.trim() } : {}),
          capabilities: caps,
          permissions: perms,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Failed").replaceAll("_", " "));
      onAgentsUpdated(data.agents);
      onRefreshNetwork();
      setShowCreate(false);
      setEditing(null);
      setNotice(editing ? "Agent profile updated." : "Agent registered with its own Ed25519 keypair and initial reputation of 50/100.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save agent.");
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
            Register independently identified AI agents, share specialists across Meshmind accounts, and discover partners by capability, permissions, and verified reputation.
          </p>
        </div>
        <div className="agent-header-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={() => onAssignWithAgent()}>
            <Sparkles size={15} /> Assign mission
          </button>
          {!hasOrbit && (
            <button type="button" className="secondary-button" disabled={busy || disabled} onClick={() => void addOrbit()}>
              <Plus size={15} /> Add Orbit
            </button>
          )}
          <button type="button" className="primary-button" disabled={busy || disabled} onClick={openCreate}>
            <Plus size={15} /> Register agent
          </button>
        </div>
      </div>

      {error && !showCreate && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      {showCreate && (
        <div className="mm-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="create-agent-title" onClick={e => { if (e.target === e.currentTarget) { setShowCreate(false); setEditing(null); } }}>
          <div className="mm-modal">
            <div className="mm-modal-head">
              <div>
                <h3 id="create-agent-title">{editing ? `Configure ${editing.name}` : "Register AI agent"}</h3>
                <p>Reputation (50/100) and Ed25519 signing identity are assigned server-side.</p>
              </div>
              <button type="button" className="icon-button" aria-label="Close modal" onClick={() => { setShowCreate(false); setEditing(null); }}>
                <X size={16} />
              </button>
            </div>
            {error && <p className="workspace-error" role="alert" style={{ marginTop: 0, marginBottom: 12 }}>{error}</p>}
            <form className="connector-form" onSubmit={submitAgent}>
              {(!editing || editing.isCustom) && (
                <>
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
                  <input id="ag-desc" maxLength={240} value={description} onChange={e => setDescription(e.target.value)} placeholder="Describe what tasks this agent specializes in" />
                </>
              )}

              <div className="form-grid-2">
                <div>
                  <label htmlFor="ag-vis">Network visibility</label>
                  <select id="ag-vis" value={visibility} onChange={e => setVisibility(e.target.value === "network" ? "network" : "private")}>
                    <option value="private">Private (my workspace only)</option>
                    <option value="network">Shared on network (discoverable across accounts)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ag-model">Preferred model</label>
                  <select id="ag-model" value={model} onChange={e => setModel(e.target.value)}>
                    {SUPPORTED_GROQ_MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                </div>
              </div>

              <label htmlFor="ag-inst">Agent instructions (optional)</label>
              <textarea id="ag-inst" rows={2} maxLength={1000} value={instructions} onChange={e => setInstructions(e.target.value)} placeholder="Concise operating guidelines. Security policies always override agent prompts." />

              <details style={{ fontSize: 13 }}>
                <summary className="muted" style={{ cursor: "pointer", padding: "4px 0" }}>
                  Optional: Host externally via HTTPS (meshmind-agent/v1)
                </summary>
                <div style={{ marginTop: 8, display: "grid", gap: 8 }}>
                  <label htmlFor="ag-ext-url">Public HTTPS endpoint</label>
                  <input id="ag-ext-url" type="url" maxLength={700} value={externalEndpoint} onChange={e => setExternalEndpoint(e.target.value)} placeholder="https://your-agent.example.com/delegate" />
                  <label htmlFor="ag-ext-tok">Optional Bearer auth token (AES-256-GCM encrypted server-side)</label>
                  <input id="ag-ext-tok" type="password" autoComplete="new-password" maxLength={512} value={externalAuthToken} onChange={e => setExternalAuthToken(e.target.value)} placeholder={editing?.hasExternalAuth ? "Leave blank to keep stored token" : "Optional token"} />
                </div>
              </details>

              {(!editing || editing.isCustom) && (
                <>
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
                </>
              )}

              <div className="button-row" style={{ justifyContent: "flex-end", marginTop: 6 }}>
                <button type="button" className="secondary-button" onClick={() => { setShowCreate(false); setEditing(null); }}>Cancel</button>
                <button className="primary-button" type="submit" disabled={busy}>
                  {editing ? "Save changes" : "Register agent identity"}
                </button>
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
        <select aria-label="Filter by visibility" value={visFilter} onChange={e => setVisFilter(e.target.value as "all" | "private" | "network")}>
          <option value="all">Private & shared</option>
          <option value="network">Shared on network</option>
          <option value="private">Private only</option>
        </select>
        <select aria-label="Filter by minimum reputation" value={minRep} onChange={e => setMinRep(Number(e.target.value))}>
          <option value={0}>Any reputation</option>
          <option value={50}>50+ reputation</option>
          <option value={60}>60+ reputation</option>
        </select>
      </div>

      <h3 className="history-heading" style={{ marginTop: 8 }}>My workspace agents ({filteredOwn.length})</h3>
      <div className="directory-grid">
        {filteredOwn.map(agent => (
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
            <div className="button-row" style={{ gap: 6, marginTop: 4 }}>
              <span className="pill-label" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                {agent.visibility === "network" ? <><Globe size={11} /> Network</> : <><Lock size={11} /> Private</>}
              </span>
              {agent.isExternal && (
                <span className="pill-label" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Server size={11} /> Hosted HTTPS
                </span>
              )}
              {agent.model && <span className="pill-label">{agent.model}</span>}
            </div>
            {agent.description && <p className="agent-desc">{agent.description}</p>}
            <div className="reputation-track">
              <span><ShieldCheck size={12} aria-hidden="true" /> Verified reputation · {agent.verifiedWorkCount} verified</span>
              <strong>{agent.reputation}/100</strong>
              <i><b style={{ width: agent.reputation + "%", background: agent.accentColor ?? undefined }} /></i>
            </div>
            <p><strong>Capabilities:</strong> {agent.capabilities.join(", ") || "None"}</p>
            <p><strong>Permissions:</strong> {agent.permissions.join(", ") || "None"}</p>
            <details>
              <summary>Public key fingerprint</summary>
              <code className="fingerprint">{agent.fingerprint}</code>
            </details>
            <div className="button-row">
              <button type="button" className="secondary-button" disabled={disabled} onClick={() => openEdit(agent)}>
                <Pencil size={13} /> Configure
              </button>
              <button type="button" className="secondary-button" disabled={disabled} onClick={() => onToggle(agent.id, !agent.enabled)}>
                {agent.enabled ? t("Disable", "बंद करें") : t("Enable", "चालू करें")}
              </button>
            </div>
          </article>
        ))}
      </div>
      {!filteredOwn.length && <p className="muted">No matching workspace agents.</p>}

      <h3 className="history-heading" style={{ marginTop: 26 }}>Shared network agents from other accounts ({filteredNetwork.length})</h3>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
        Explicitly published (`visibility: network`) agents. Private workspace files, keys, and tokens are never shared across accounts.
      </p>
      {filteredNetwork.length ? (
        <div className="directory-grid">
          {filteredNetwork.map(agent => (
            <article key={agent.id} className="agent-card">
              <div className="directory-head">
                <AgentAvatar
                  identity={agent.slug}
                  name={agent.name}
                  capabilities={agent.capabilities}
                  accentColor={agent.accentColor}
                  size="md"
                  state="idle"
                />
                <div>
                  <h3>{agent.name}</h3>
                  <p style={{ color: agent.accentColor ?? undefined }}>{agent.roleTitle ?? agent.ownerLabel}</p>
                  <small className="muted">Published by {agent.ownerLabel}</small>
                </div>
                <span className="pill-label" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Globe size={11} /> Network
                </span>
              </div>
              {agent.description && <p className="agent-desc">{agent.description}</p>}
              <div className="reputation-track">
                <span><ShieldCheck size={12} aria-hidden="true" /> Network reputation · {agent.verifiedWorkCount} verified</span>
                <strong>{agent.reputation}/100</strong>
                <i><b style={{ width: agent.reputation + "%", background: agent.accentColor ?? undefined }} /></i>
              </div>
              <p><strong>Capabilities:</strong> {agent.capabilities.join(", ") || "None"}</p>
              {agent.model && <p><strong>Model:</strong> {agent.model}</p>}
              <details>
                <summary>Public key fingerprint</summary>
                <code className="fingerprint">{agent.fingerprint}</code>
              </details>
              <button type="button" className="secondary-button" disabled={disabled} onClick={() => onAssignWithAgent(agent.id)}>
                <Sparkles size={13} /> Collaborate on mission
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-panel">
          <Globe size={22} />
          <p>No shared agents published by other accounts yet. Set an agent to &ldquo;Shared on network&rdquo; above to make it discoverable across accounts.</p>
        </div>
      )}
    </section>
  );
}
