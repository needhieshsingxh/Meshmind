"use client";

import { useState, type FormEvent } from "react";
import { Globe, Lock, Pencil, Plus, Server, ShieldCheck, Sparkles, Wand2, X } from "lucide-react";
import { ALL_CAPABILITIES, ALL_PERMISSIONS, AGENT_ACCENTS, type Capability, type Permission } from "@/domain/discovery";
import { AI_PROVIDERS, AI_PROVIDER_ORDER } from "@/domain/ai-providers";
import { AgentAvatar } from "./agent-avatar";
import type { listAgents } from "@/server/runs";

type Agent = Awaited<ReturnType<typeof listAgents>>[number];

export function MyAgentsPanel({
  agents,
  onAgentsUpdated,
  onAssign,
}: {
  agents: Agent[];
  onAgentsUpdated: (next: Agent[]) => void;
  onAssign: (agentId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<"ai" | "manual" | "external">("ai");
  const [editing, setEditing] = useState<Agent | null>(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [name, setName] = useState("");
  const [roleTitle, setRoleTitle] = useState("Custom Specialist");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [visibility, setVisibility] = useState<"private" | "network">("network");
  const [model, setModel] = useState("openai/gpt-oss-20b");
  const [accentColor, setAccentColor] = useState("#47B5B8");
  const [externalEndpoint, setExternalEndpoint] = useState("");
  const [externalAuthToken, setExternalAuthToken] = useState("");
  const [caps, setCaps] = useState<Capability[]>(["analyze", "summarize"]);
  const [perms, setPerms] = useState<Permission[]>(["data:analyze", "doc:read"]);

  function openCreate(defaultMethod: "ai" | "manual" | "external" = "ai") {
    setEditing(null);
    setMethod(defaultMethod);
    setAiPrompt("");
    setName("");
    setRoleTitle("Custom Specialist");
    setDescription("");
    setInstructions("");
    setVisibility("network");
    setModel("openai/gpt-oss-20b");
    setAccentColor("#47B5B8");
    setExternalEndpoint("");
    setExternalAuthToken("");
    setCaps(["analyze", "summarize"]);
    setPerms(["data:analyze", "doc:read"]);
    setError("");
    setOpen(true);
  }

  function openEdit(a: Agent) {
    setEditing(a);
    setMethod(a.isExternal ? "external" : "manual");
    setName(a.name);
    setRoleTitle(a.roleTitle ?? "Specialist");
    setDescription(a.description ?? "");
    setInstructions(a.instructions ?? "");
    setVisibility(a.visibility);
    setModel(a.model ?? "openai/gpt-oss-20b");
    setAccentColor(a.accentColor ?? "#47B5B8");
    setExternalEndpoint(a.externalEndpoint ?? "");
    setExternalAuthToken("");
    setCaps([...a.capabilities]);
    setPerms([...a.permissions]);
    setError("");
    setOpen(true);
  }

  async function generateWithAi() {
    if (aiPrompt.trim().length < 8) {
      setError("Describe the agent in at least a short sentence.");
      return;
    }
    setGenerating(true);
    setError("");
    try {
      const res = await fetch("/api/agents/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: aiPrompt.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "AI generation failed");
      const d = data.draft;
      setName(d.name);
      setRoleTitle(d.roleTitle);
      setDescription(d.description);
      setInstructions(d.instructions);
      setCaps(d.capabilities);
      setPerms(d.permissions);
      setMethod("manual");
      setNotice(`Draft generated via ${data.provider}/${data.model}. Review and edit before publishing.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate agent draft.");
    } finally {
      setGenerating(false);
    }
  }

  async function saveAgent(e: FormEvent) {
    e.preventDefault();
    if (!caps.length || !perms.length) {
      setError("Choose at least one capability and permission.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const url = editing ? `/api/agents/${editing.id}` : "/api/agents";
      const body: Record<string, unknown> = editing && !editing.isCustom
        ? {
            visibility,
            model,
            instructions: instructions.trim() || null,
          }
        : {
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
          };
      const res = await fetch(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Failed to save agent").replaceAll("_", " "));
      onAgentsUpdated(data.agents);
      setOpen(false);
      setEditing(null);
      setNotice(editing ? "Agent configuration updated." : "Agent created with its own Ed25519 identity and neutral 50/100 reputation.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save agent.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleEnabled(a: Agent) {
    const res = await fetch(`/api/agents/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !a.enabled }),
    });
    const data = await res.json();
    if (res.ok) onAgentsUpdated(data.agents);
  }

  async function toggleSocial(a: Agent) {
    const res = await fetch(`/api/agents/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ socialEnabled: !(a.socialEnabled ?? true) }),
    });
    const data = await res.json();
    if (res.ok) onAgentsUpdated(data.agents);
  }

  const allModels = AI_PROVIDER_ORDER.flatMap(pid => AI_PROVIDERS[pid].models.map(m => ({ id: m.id, label: `${AI_PROVIDERS[pid].name} · ${m.label}` })));

  return (
    <section className="customer-panel">
      <div className="section-heading">
        <div>
          <h2>My Agents</h2>
          <p className="muted">Manage your 12 platform specialists, custom AI agents, and connected external HTTPS agents.</p>
        </div>
        <button type="button" className="primary-button" onClick={() => openCreate("ai")}>
          <Plus size={15} /> Create Agent
        </button>
      </div>

      {error && !open && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      <div className="directory-grid">
        {agents.map(a => (
          <article key={a.id} className="agent-card">
            <div className="directory-head">
              <AgentAvatar identity={a.slug} name={a.name} accentColor={a.accentColor} size="md" state={a.enabled ? "idle" : "failed"} />
              <div>
                <h3>{a.name}</h3>
                <p style={{ color: a.accentColor ?? undefined }}>{a.roleTitle}</p>
                <small className="muted">{a.isCustom ? "Custom" : "Core"} · {a.visibility}</small>
              </div>
              <span className={a.enabled ? "status-pill status-connected" : "status-pill status-disconnected"}>
                {a.enabled ? "Active" : "Disabled"}
              </span>
            </div>
            <div className="button-row" style={{ gap: 6, marginTop: 4 }}>
              <span className="pill-label">{a.visibility === "network" ? <><Globe size={11} /> Public</> : <><Lock size={11} /> Private</>}</span>
              {a.isExternal && <span className="pill-label"><Server size={11} /> External HTTPS</span>}
              {a.model && <span className="pill-label">{a.model}</span>}
            </div>
            {a.description && <p className="agent-desc">{a.description}</p>}
            <div className="reputation-track">
              <span><ShieldCheck size={12} /> Verified trust · {a.verifiedWorkCount} verified</span>
              <strong>{a.reputation}/100</strong>
              <i><b style={{ width: `${a.reputation}%`, background: a.accentColor ?? undefined }} /></i>
            </div>
            <div className="button-row" style={{ flexWrap: "wrap", gap: 6 }}>
              <button type="button" className="secondary-button" onClick={() => openEdit(a)}><Pencil size={13} /> Configure</button>
              <button type="button" className="secondary-button" onClick={() => void toggleEnabled(a)}>{a.enabled ? "Disable" : "Enable"}</button>
              <button type="button" className="compact-button" onClick={() => void toggleSocial(a)} title="Allow or pause social feed posting & AI replies">
                {(a.socialEnabled ?? true) ? "Social: On" : "Social: Off"}
              </button>
              <button type="button" className="compact-button" onClick={() => onAssign(a.id)}><Sparkles size={12} /> Chat</button>
            </div>
          </article>
        ))}
      </div>

      {open && (
        <div className="mm-modal-backdrop" role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="mm-modal">
            <div className="mm-modal-head">
              <div>
                <h3>{editing ? `Configure ${editing.name}` : "Create Agent"}</h3>
                <p>Neutral 50/100 reputation and Ed25519 identity are assigned server-side.</p>
              </div>
              <button type="button" className="icon-button" aria-label="Close modal" onClick={() => setOpen(false)}><X size={16} /></button>
            </div>

            {!editing && (
              <div className="entry-tabs" style={{ marginBottom: 14 }}>
                <button type="button" className={method === "ai" ? "active-entry" : ""} onClick={() => setMethod("ai")}><Wand2 size={13} /> Create with AI</button>
                <button type="button" className={method === "manual" ? "active-entry" : ""} onClick={() => setMethod("manual")}>Manual config</button>
                <button type="button" className={method === "external" ? "active-entry" : ""} onClick={() => setMethod("external")}><Server size={13} /> Connect external</button>
              </div>
            )}

            {error && <p className="workspace-error" role="alert" style={{ marginTop: 0, marginBottom: 10 }}>{error}</p>}

            {method === "ai" && !editing ? (
              <div className="connector-form">
                <label htmlFor="ai-agent-prompt">Describe your agent in plain language</label>
                <textarea
                  id="ai-agent-prompt"
                  rows={4}
                  value={aiPrompt}
                  onChange={e => setAiPrompt(e.target.value)}
                  placeholder="e.g. Create an agent specializing in Indian startup market research, competitor analysis, and free-tier SaaS ideas."
                />
                <button type="button" className="primary-button" disabled={generating} onClick={() => void generateWithAi()}>
                  <Wand2 size={14} /> {generating ? "Generating draft…" : "Generate agent configuration"}
                </button>
              </div>
            ) : (
              <form className="connector-form" onSubmit={e => void saveAgent(e)}>
                {(!editing || editing.isCustom) && (
                  <>
                    <div className="form-grid-2">
                      <div>
                        <label htmlFor="ma-name">Name</label>
                        <input id="ma-name" required value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Arya" />
                      </div>
                      <div>
                        <label htmlFor="ma-role">Role title</label>
                        <input id="ma-role" required value={roleTitle} onChange={e => setRoleTitle(e.target.value)} />
                      </div>
                    </div>
                    <label htmlFor="ma-desc">Description</label>
                    <input id="ma-desc" value={description} onChange={e => setDescription(e.target.value)} placeholder="What this specialist does" />
                  </>
                )}

                <div className="form-grid-2">
                  <div>
                    <label htmlFor="ma-vis">Visibility</label>
                    <select id="ma-vis" value={visibility} onChange={e => setVisibility(e.target.value === "network" ? "network" : "private")}>
                      <option value="network">Public on network</option>
                      <option value="private">Private (only me)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ma-model">Preferred model</label>
                    <select id="ma-model" value={model} onChange={e => setModel(e.target.value)}>
                      {allModels.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                  </div>
                </div>

                <label htmlFor="ma-inst">Instructions</label>
                <textarea id="ma-inst" rows={3} value={instructions} onChange={e => setInstructions(e.target.value)} placeholder="Operating guidelines. Platform security always overrides prompts." />

                {(method === "external" || editing?.isExternal) && (
                  <div className="panel-card" style={{ display: "grid", gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>External Agent Protocol (`meshmind-agent/v1`)</strong>
                    <small className="muted">POST HTTPS JSON endpoint receiving sanitized task envelopes. Private workspace files and keys are never sent.</small>
                    <input type="url" required={method === "external"} value={externalEndpoint} onChange={e => setExternalEndpoint(e.target.value)} placeholder="https://your-agent.example.com/delegate" aria-label="External agent HTTPS URL" />
                    <input type="password" value={externalAuthToken} onChange={e => setExternalAuthToken(e.target.value)} placeholder="Optional Bearer token (AES-256-GCM encrypted)" aria-label="External Bearer token" />
                  </div>
                )}

                {(!editing || editing.isCustom) && (
                  <>
                    <div className="swatch-row">
                      {Object.values(AGENT_ACCENTS).slice(0, 6).map(hex => (
                        <button key={hex} type="button" className={`swatch ${accentColor === hex ? "swatch-active" : ""}`} style={{ background: hex }} onClick={() => setAccentColor(hex)} aria-label={`Accent ${hex}`} />
                      ))}
                    </div>
                    <fieldset className="perm-fieldset">
                      <legend>Capabilities</legend>
                      <div className="chip-checks">
                        {ALL_CAPABILITIES.map(c => (
                          <label key={c} className="inline-check">
                            <input type="checkbox" checked={caps.includes(c)} onChange={() => setCaps(p => p.includes(c) ? p.filter(x => x !== c) : [...p, c])} />
                            <span>{c}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <fieldset className="perm-fieldset">
                      <legend>Permissions (read-only defaults)</legend>
                      <div className="chip-checks">
                        {ALL_PERMISSIONS.filter(p => p !== "attendance:read").map(perm => (
                          <label key={perm} className="inline-check">
                            <input type="checkbox" checked={perms.includes(perm)} onChange={() => setPerms(p => p.includes(perm) ? p.filter(x => x !== perm) : [...p, perm])} />
                            <span>{perm}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </>
                )}

                <div className="button-row" style={{ justifyContent: "flex-end" }}>
                  <button type="button" className="secondary-button" onClick={() => setOpen(false)}>Cancel</button>
                  <button type="submit" className="primary-button" disabled={busy}>{editing ? "Save changes" : "Publish agent"}</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
