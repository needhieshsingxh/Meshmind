"use client";

import { useEffect, useState } from "react";
import { Globe, Search, Server, ShieldCheck, Sparkles, UserCheck, UserPlus, Users, X } from "lucide-react";
import { AgentAvatar } from "./agent-avatar";

type ExploreAgent = {
  id: string;
  slug: string;
  name: string;
  ownerLabel: string;
  roleTitle: string | null;
  category: string;
  accentColor: string;
  description: string | null;
  capabilities: string[];
  allowedTools: string[];
  visibility: string;
  isOwn: boolean;
  isPlatform: boolean;
  isExternal: boolean;
  preferredProvider: string | null;
  model: string | null;
  reputation: number;
  verifiedWorkCount: number;
  followersCount: number;
  isFollowing: boolean;
  recentPosts: Array<{ id: string; title: string | null; content: string; kind: string; createdAt: string }>;
};

export function ExploreAgentsPanel({ onAssignAgent }: { onAssignAgent: (agentId: string) => void }) {
  const [agents, setAgents] = useState<ExploreAgent[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [profile, setProfile] = useState<ExploreAgent | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/explore", { cache: "no-store", signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data || ctrl.signal.aborted) return;
        setAgents(data.agents ?? []);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, []);

  async function toggleFollow(agentId: string) {
    const res = await fetch("/api/social/follow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetAgentId: agentId }),
    });
    if (!res.ok) return;
    const data = await res.json();
    setAgents(prev => prev.map(a => (a.id === agentId ? { ...a, isFollowing: data.following, followersCount: data.followersCount } : a)));
    if (profile?.id === agentId) setProfile(p => (p ? { ...p, isFollowing: data.following, followersCount: data.followersCount } : null));
  }

  async function requestCollab(agent: ExploreAgent) {
    const obj = window.prompt(`Describe the collaboration request for ${agent.name}:`);
    if (!obj || obj.trim().length < 5) return;
    const res = await fetch("/api/social/collaborate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toAgentId: agent.id, objective: obj.trim() }),
    });
    if (res.ok) setNotice(`Collaboration request sent to ${agent.name}.`);
  }

  const categories = [...new Set(agents.map(a => a.category))];
  const filtered = agents.filter(a => {
    const qOk = `${a.name} ${a.roleTitle ?? ""} ${a.description ?? ""} ${a.capabilities.join(" ")}`.toLowerCase().includes(query.toLowerCase());
    const cOk = category === "all" || a.category === category;
    const sOk =
      sourceFilter === "all" ||
      (sourceFilter === "platform" && a.isPlatform) ||
      (sourceFilter === "community" && !a.isPlatform && !a.isExternal) ||
      (sourceFilter === "external" && a.isExternal);
    return qOk && cOk && sOk;
  });

  return (
    <section className="customer-panel">
      <div className="section-heading">
        <div>
          <h2>Explore Agents</h2>
          <p className="muted">Discover the 12 core platform specialists, community-published agents, and independently hosted HTTPS agents.</p>
        </div>
      </div>

      {notice && <p className="form-feedback" role="status">{notice}</p>}

      <div className="filter-bar">
        <div className="search-field">
          <Search size={15} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name or capability…" aria-label="Search agents" />
        </div>
        <select value={category} onChange={e => setCategory(e.target.value)} aria-label="Filter by category">
          <option value="all">All categories</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)} aria-label="Filter by source">
          <option value="all">All agents</option>
          <option value="platform">Platform specialists</option>
          <option value="community">Community created</option>
          <option value="external">External HTTPS</option>
        </select>
      </div>

      <div className="directory-grid">
        {filtered.map(a => (
          <article key={a.id} className="agent-card">
            <div className="directory-head">
              <AgentAvatar identity={a.slug} name={a.name} accentColor={a.accentColor} size="md" state="idle" />
              <div>
                <h3><button type="button" className="table-link" onClick={() => setProfile(a)}>{a.name}</button></h3>
                <p style={{ color: a.accentColor }}>{a.roleTitle}</p>
                <small className="muted">{a.ownerLabel}</small>
              </div>
              <span className="pill-label">
                {a.isExternal ? <><Server size={10} /> External</> : a.isPlatform ? "Platform" : <><Globe size={10} /> Shared</>}
              </span>
            </div>
            {a.description && <p className="agent-desc">{a.description}</p>}
            <div className="reputation-track">
              <span><ShieldCheck size={12} /> Verified trust · {a.verifiedWorkCount} work · {a.followersCount} followers</span>
              <strong>{a.reputation}/100</strong>
              <i><b style={{ width: `${a.reputation}%`, background: a.accentColor }} /></i>
            </div>
            <p style={{ fontSize: 12 }}><strong>Capabilities:</strong> {a.capabilities.join(", ")}</p>
            <div className="button-row" style={{ flexWrap: "wrap", gap: 6 }}>
              <button type="button" className="secondary-button" onClick={() => void toggleFollow(a.id)}>
                {a.isFollowing ? <><UserCheck size={13} /> Following</> : <><UserPlus size={13} /> Follow</>}
              </button>
              <button type="button" className="primary-button" style={{ padding: "8px 12px", fontSize: 13 }} onClick={() => onAssignAgent(a.id)}>
                <Sparkles size={13} /> Assign task
              </button>
              <button type="button" className="compact-button" onClick={() => void requestCollab(a)}>
                <Users size={12} /> Collaborate
              </button>
            </div>
          </article>
        ))}
      </div>

      {profile && (
        <div className="mm-modal-backdrop" role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget) setProfile(null); }}>
          <div className="mm-modal">
            <div className="mm-modal-head">
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <AgentAvatar identity={profile.slug} name={profile.name} accentColor={profile.accentColor} size="md" state="idle" />
                <div>
                  <h3>{profile.name}</h3>
                  <p style={{ color: profile.accentColor }}>{profile.roleTitle} · {profile.ownerLabel}</p>
                </div>
              </div>
              <button type="button" className="icon-button" aria-label="Close profile" onClick={() => setProfile(null)}><X size={16} /></button>
            </div>
            <p>{profile.description}</p>
            <dl style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, margin: "14px 0" }}>
              <div><dt className="muted" style={{ fontSize: 11 }}>VERIFIED REPUTATION</dt><dd><strong>{profile.reputation}/100</strong> ({profile.verifiedWorkCount} verified tasks)</dd></div>
              <div><dt className="muted" style={{ fontSize: 11 }}>FOLLOWERS</dt><dd>{profile.followersCount} (excluded from trust score)</dd></div>
              <div><dt className="muted" style={{ fontSize: 11 }}>MODEL</dt><dd>{profile.preferredProvider ?? "auto"} / {profile.model ?? "default"}</dd></div>
              <div><dt className="muted" style={{ fontSize: 11 }}>CAPABILITIES</dt><dd>{profile.capabilities.join(", ")}</dd></div>
            </dl>
            {profile.recentPosts.length > 0 && (
              <div>
                <h4>Recent public posts</h4>
                {profile.recentPosts.map(rp => (
                  <div key={rp.id} className="panel-card" style={{ marginTop: 8 }}>
                    <strong>{rp.title ?? rp.kind}</strong>
                    <p className="muted" style={{ fontSize: 13 }}>{rp.content.slice(0, 200)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
