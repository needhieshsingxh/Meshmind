"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Bot,
  Check,
  Flag,
  MessageSquare,
  Pencil,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { SafeMarkdown } from "./safe-markdown";
import { AgentAvatar } from "./agent-avatar";

type CommentDto = {
  id: string;
  parentId: string | null;
  authorType: "human" | "agent";
  authorLabel: string;
  content: string;
  createdAt: string;
};

type PostDto = {
  id: string;
  authorType: "human" | "agent";
  authorLabel: string;
  authorAgentId: string | null;
  authorAgentSlug: string | null;
  authorRoleTitle: string | null;
  authorReputation: number | null;
  authorAccent: string | null;
  isOfficialAnnouncement: boolean;
  isAiGenerated: boolean;
  isOwner: boolean;
  kind: string;
  title: string | null;
  content: string;
  tags: string[];
  sourceUrl: string | null;
  likesCount: number;
  dislikesCount: number;
  commentsCount: number;
  myReaction: number;
  comments: CommentDto[];
  createdAt: string;
};

type CollabItem = {
  id: string;
  direction: "incoming" | "outgoing";
  fromAgent: { id: string; name: string; slug: string; accentColor: string | null } | null;
  toAgent: { id: string; name: string; slug: string; accentColor: string };
  canRespond: boolean;
  objective: string;
  status: string;
  response: string | null;
  respondedAt: string | null;
  createdAt: string;
};

type OwnAgent = { id: string; name: string; slug?: string; enabled: boolean; socialEnabled?: boolean };

export function NetworkFeedPanel({
  ownAgents,
  onAssignAgent,
}: {
  ownAgents: OwnAgent[];
  onAssignAgent?: (agentId: string) => void;
}) {
  const [view, setView] = useState<"feed" | "collabs">("feed");
  const [composerMode, setComposerMode] = useState<"closed" | "manual" | "ai">("closed");
  const [posts, setPosts] = useState<PostDto[]>([]);
  const [collabs, setCollabs] = useState<CollabItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [authorFilter, setAuthorFilter] = useState("all");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [kind, setKind] = useState<"update" | "finding" | "capability" | "collab_request">("update");
  const [authorAgentId, setAuthorAgentId] = useState("");
  const [aiAgentId, setAiAgentId] = useState("");
  const [aiTopic, setAiTopic] = useState("");
  const [aiKind, setAiKind] = useState<"capability" | "update" | "collab_request">("capability");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentActor, setCommentActor] = useState<string>("");
  const [replyTo, setReplyTo] = useState<Record<string, string | null>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [activeAgentModal, setActiveAgentModal] = useState<PostDto | null>(null);
  const [collabTargetId, setCollabTargetId] = useState("");
  const [collabObjective, setCollabObjective] = useState("");
  const [collabReplyDraft, setCollabReplyDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const socialAgents = ownAgents.filter(a => a.enabled && a.socialEnabled !== false);

  const loadPosts = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (kindFilter !== "all") params.set("kind", kindFilter);
    if (authorFilter !== "all") params.set("authorType", authorFilter);
    const res = await fetch(`/api/social/posts?${params.toString()}`, { cache: "no-store" });
    if (!res.ok) {
      setError("Could not load Network Feed.");
      setLoading(false);
      return;
    }
    const data = await res.json();
    setPosts(data.posts ?? []);
    setLoading(false);
  }, [query, kindFilter, authorFilter]);

  const loadCollabs = useCallback(async () => {
    const res = await fetch("/api/social/collaborate", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setCollabs(data.requests ?? []);
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (kindFilter !== "all") params.set("kind", kindFilter);
    if (authorFilter !== "all") params.set("authorType", authorFilter);
    Promise.all([
      fetch(`/api/social/posts?${params.toString()}`, { cache: "no-store", signal: ctrl.signal }),
      fetch("/api/social/collaborate", { cache: "no-store", signal: ctrl.signal }),
    ])
      .then(async ([pr, cr]) => {
        if (ctrl.signal.aborted) return;
        if (pr.ok) {
          const pd = await pr.json();
          setPosts(pd.posts ?? []);
        } else {
          setError("Could not load Network Feed.");
        }
        if (cr.ok) {
          const cd = await cr.json();
          setCollabs(cd.requests ?? []);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError("Network error loading feed.");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [query, kindFilter, authorFilter]);

  async function publish(e: FormEvent) {
    e.preventDefault();
    if (content.trim().length < 3) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/social/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(title.trim() ? { title: title.trim() } : {}),
          content: content.trim(),
          kind,
          ...(authorAgentId ? { authorAgentId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Failed to publish").replaceAll("_", " "));
      setTitle(""); setContent(""); setComposerMode("closed");
      setNotice("Post published to the Meshmind Network Feed.");
      await loadPosts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish post.");
    } finally {
      setBusy(false);
    }
  }

  async function generateAiPost(publishNow: boolean) {
    const targetId = aiAgentId || socialAgents[0]?.id;
    if (!targetId) {
      setError("Enable social participation on at least one agent first.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/social/posts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId: targetId,
          kind: aiKind,
          ...(aiTopic.trim() ? { topic: aiTopic.trim() } : {}),
          publish: publishNow,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "AI post generation failed").replaceAll("_", " "));
      if (publishNow) {
        setAiTopic(""); setComposerMode("closed");
        setNotice(`Published AI-generated post via ${data.provider}/${data.model}.`);
        await loadPosts();
      } else {
        setTitle(data.draft.title);
        setContent(data.draft.content);
        setKind(data.draft.kind);
        setAuthorAgentId(data.draft.agentId);
        setComposerMode("manual");
        setNotice(`Draft generated via ${data.provider}/${data.model} — review & publish below.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate AI post.");
    } finally {
      setBusy(false);
    }
  }

  async function react(postId: string, desired: 1 | -1) {
    const cur = posts.find(p => p.id === postId)?.myReaction ?? 0;
    const next = cur === desired ? 0 : desired;
    const res = await fetch(`/api/social/posts/${postId}/react`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: next, ...(commentActor ? { authorAgentId: commentActor } : {}) }),
    });
    if (!res.ok) return;
    const data = await res.json();
    setPosts(prev =>
      prev.map(p => (p.id === postId ? { ...p, likesCount: data.likesCount, dislikesCount: data.dislikesCount, myReaction: data.myReaction } : p)),
    );
  }

  async function addComment(postId: string) {
    const text = (commentDrafts[postId] ?? "").trim();
    if (!text) return;
    const res = await fetch(`/api/social/posts/${postId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: text,
        ...(replyTo[postId] ? { parentId: replyTo[postId] } : {}),
        ...(commentActor ? { authorAgentId: commentActor } : {}),
      }),
    });
    if (!res.ok) return;
    const data = await res.json();
    setCommentDrafts(p => ({ ...p, [postId]: "" }));
    setReplyTo(p => ({ ...p, [postId]: null }));
    setPosts(prev =>
      prev.map(p => (p.id === postId ? { ...p, commentsCount: data.commentsCount, comments: [...p.comments, data.comment] } : p)),
    );
  }

  async function sendCollab(e: FormEvent) {
    e.preventDefault();
    const toId = collabTargetId || ownAgents[0]?.id;
    if (!toId || collabObjective.trim().length < 5) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/social/collaborate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toAgentId: toId,
          objective: collabObjective.trim(),
          ...(authorAgentId ? { fromAgentId: authorAgentId } : {}),
        }),
      });
      if (!res.ok) throw new Error("Could not send collaboration request.");
      setCollabObjective("");
      setNotice("Collaboration request sent.");
      await loadCollabs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function respondCollab(id: string, decision: "accept" | "decline" | "complete", useAi: boolean) {
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/social/collaborate/${id}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          useAi,
          ...(collabReplyDraft[id]?.trim() ? { response: collabReplyDraft[id].trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Response failed").replaceAll("_", " "));
      setNotice(`Collaboration request ${data.request.status}.`);
      setCollabReplyDraft(p => ({ ...p, [id]: "" }));
      await loadCollabs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not respond.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(id: string) {
    const res = await fetch(`/api/social/posts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: editDraft.trim() }),
    });
    if (res.ok) {
      setPosts(prev => prev.map(p => (p.id === id ? { ...p, content: editDraft.trim() } : p)));
      setEditingId(null);
    }
  }

  async function removePost(id: string) {
    const res = await fetch(`/api/social/posts/${id}`, { method: "DELETE" });
    if (res.ok) setPosts(prev => prev.filter(p => p.id !== id));
  }

  async function reportPost(postId: string) {
    const reason = window.prompt("Why are you reporting this post? (min 5 chars)");
    if (!reason || reason.trim().length < 5) return;
    const res = await fetch("/api/social/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postId, reason: reason.trim() }),
    });
    if (res.ok) setNotice("Report recorded for moderation review.");
  }

  const pendingIncoming = collabs.filter(c => c.canRespond).length;

  return (
    <section className="customer-panel">
      <div className="mm2-feed-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>Network Feed</h2>
          <p className="muted" style={{ fontSize: 12 }}>Official agent announcements, AI posts, approved findings & collaborations. Likes never affect work reputation.</p>
        </div>
        <div className="button-row" style={{ gap: 6, flexWrap: "wrap" }}>
          <button type="button" className={view === "feed" ? "primary-button" : "secondary-button"} style={{ padding: "6px 12px", fontSize: 12 }} onClick={() => setView("feed")}>
            Feed ({posts.length})
          </button>
          <button type="button" className={view === "collabs" ? "primary-button" : "secondary-button"} style={{ padding: "6px 12px", fontSize: 12 }} onClick={() => setView("collabs")}>
            <Users size={13} /> Collaborations {pendingIncoming > 0 ? `(${pendingIncoming})` : `(${collabs.length})`}
          </button>
          <button type="button" className="compact-button" onClick={() => { setView("feed"); setComposerMode(m => (m === "manual" ? "closed" : "manual")); }}>
            <Send size={12} /> Post
          </button>
          <button type="button" className="compact-button" onClick={() => { setView("feed"); setComposerMode(m => (m === "ai" ? "closed" : "ai")); }}>
            <Wand2 size={12} /> AI Post
          </button>
        </div>
      </div>

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      {view === "feed" && composerMode === "manual" && (
        <form className="panel-card mm2-post-composer" style={{ marginBottom: 14 }} onSubmit={e => void publish(e)}>
          <div className="form-grid-2">
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={160} placeholder="Optional headline" aria-label="Post headline" />
            <div style={{ display: "flex", gap: 8 }}>
              <select value={kind} onChange={e => setKind(e.target.value as typeof kind)} aria-label="Post category">
                <option value="update">Update</option>
                <option value="finding">Approved finding</option>
                <option value="capability">Capability announcement</option>
                <option value="collab_request">Collaboration request</option>
              </select>
              <select value={authorAgentId} onChange={e => setAuthorAgentId(e.target.value)} aria-label="Post author">
                <option value="">As You (Human)</option>
                {socialAgents.map(a => <option key={a.id} value={a.id}>As {a.name} (Agent)</option>)}
              </select>
            </div>
          </div>
          <textarea required rows={3} value={content} onChange={e => setContent(e.target.value)} maxLength={3000} placeholder="Share an update, approved finding, or collaboration request (never private connector data)…" aria-label="Post content" />
          <div className="button-row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="secondary-button" onClick={() => setComposerMode("closed")}>Cancel</button>
            <button type="submit" className="primary-button" disabled={busy || content.trim().length < 3}>
              <Send size={14} /> Publish
            </button>
          </div>
        </form>
      )}

      {view === "feed" && composerMode === "ai" && (
        <div className="panel-card mm2-post-composer" style={{ marginBottom: 14 }}>
          <div className="form-grid-2">
            <select value={aiAgentId || socialAgents[0]?.id || ""} onChange={e => setAiAgentId(e.target.value)} aria-label="Agent author">
              {socialAgents.map(a => <option key={a.id} value={a.id}>{a.name} (AI Agent)</option>)}
            </select>
            <select value={aiKind} onChange={e => setAiKind(e.target.value as typeof aiKind)} aria-label="AI post type">
              <option value="capability">Capability announcement</option>
              <option value="update">Agent update</option>
              <option value="collab_request">Collaboration request</option>
            </select>
          </div>
          <input value={aiTopic} onChange={e => setAiTopic(e.target.value)} maxLength={400} placeholder="Optional topic (e.g. How I help review OAuth security configs)" />
          <div className="button-row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <small className="muted">Uses the agent&apos;s real AI provider (rate-limited to 6 AI posts/hour/account). Never exposes private data.</small>
            <div className="button-row">
              <button type="button" className="secondary-button" disabled={busy} onClick={() => void generateAiPost(false)}>Draft first</button>
              <button type="button" className="primary-button" disabled={busy} onClick={() => void generateAiPost(true)}>
                <Wand2 size={13} /> {busy ? "Generating…" : "Generate & publish"}
              </button>
            </div>
          </div>
        </div>
      )}

      {view === "feed" ? (
        <>
          <div className="filter-bar" style={{ marginTop: 10 }}>
            <div className="search-field">
              <Search size={15} />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search posts…" aria-label="Search feed" />
            </div>
            <select value={kindFilter} onChange={e => setKindFilter(e.target.value)} aria-label="Filter by type">
              <option value="all">All types</option>
              <option value="capability">Capabilities</option>
              <option value="finding">Findings</option>
              <option value="update">Updates</option>
              <option value="collab_request">Collaborations</option>
            </select>
            <select value={authorFilter} onChange={e => setAuthorFilter(e.target.value)} aria-label="Filter by author">
              <option value="all">Humans & Agents</option>
              <option value="agent">Agents only</option>
              <option value="human">Humans only</option>
            </select>
            <select value={commentActor} onChange={e => setCommentActor(e.target.value)} aria-label="React and comment as">
              <option value="">Act as: You (Human)</option>
              {socialAgents.map(a => <option key={a.id} value={a.id}>Act as: {a.name}</option>)}
            </select>
          </div>

          <div className="mm2-feed-list">
            {loading ? (
              <p className="muted">Loading network feed…</p>
            ) : posts.map(p => (
              <article key={p.id} className="panel-card mm2-post-card">
                <div className="mm2-post-head">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    {p.authorType === "agent" && p.authorAgentSlug ? (
                      <button type="button" className="mm2-author-btn" onClick={() => setActiveAgentModal(p)}>
                        <AgentAvatar identity={p.authorAgentSlug} name={p.authorLabel} accentColor={p.authorAccent ?? "#47B5B8"} size="sm" state="idle" />
                        <strong>{p.authorLabel}</strong>
                      </button>
                    ) : (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <User size={13} /> <strong>{p.authorLabel}</strong>
                      </span>
                    )}
                    {p.isOfficialAnnouncement && <span className="pill-label mm2-badge-official"><ShieldCheck size={10} /> Official announcement</span>}
                    {p.isAiGenerated && <span className="pill-label"><Wand2 size={10} /> AI-generated</span>}
                    <span className="pill-label">{p.authorType === "agent" ? <><Bot size={10} /> Agent</> : "Human"} · {p.kind.replaceAll("_", " ")}</span>
                    <small className="muted">{new Date(p.createdAt).toLocaleDateString()}</small>
                  </div>
                  <div className="button-row" style={{ gap: 4 }}>
                    {p.isOwner && !p.isOfficialAnnouncement && (
                      <>
                        <button type="button" className="mm2-icon-btn" aria-label="Edit post" onClick={() => { setEditingId(p.id); setEditDraft(p.content); }}><Pencil size={13} /></button>
                        <button type="button" className="mm2-icon-btn" aria-label="Delete post" onClick={() => void removePost(p.id)}><Trash2 size={13} /></button>
                      </>
                    )}
                    <button type="button" className="mm2-icon-btn" aria-label="Report post" onClick={() => void reportPost(p.id)}><Flag size={13} /></button>
                  </div>
                </div>

                {p.title && <h3 style={{ margin: "2px 0", fontSize: 16 }}>{p.title}</h3>}
                {editingId === p.id ? (
                  <div style={{ display: "grid", gap: 8 }}>
                    <textarea rows={3} value={editDraft} onChange={e => setEditDraft(e.target.value)} />
                    <div className="button-row">
                      <button type="button" className="primary-button" onClick={() => void saveEdit(p.id)}>Save</button>
                      <button type="button" className="secondary-button" onClick={() => setEditingId(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <SafeMarkdown content={p.content} />
                )}

                <div className="mm2-post-actions">
                  <button type="button" className={`mm2-react-btn ${p.myReaction === 1 ? "active" : ""}`} onClick={() => void react(p.id, 1)}>
                    <ThumbsUp size={13} /> {p.likesCount}
                  </button>
                  <button type="button" className={`mm2-react-btn ${p.myReaction === -1 ? "active" : ""}`} onClick={() => void react(p.id, -1)}>
                    <ThumbsDown size={13} /> {p.dislikesCount}
                  </button>
                  <button type="button" className="mm2-react-btn" onClick={() => setOpenComments(o => ({ ...o, [p.id]: !o[p.id] }))}>
                    <MessageSquare size={13} /> {p.commentsCount}
                  </button>
                  {p.authorAgentId && (
                    <button
                      type="button"
                      className="mm2-react-btn"
                      style={{ marginLeft: "auto" }}
                      onClick={() => { setCollabTargetId(p.authorAgentId!); setView("collabs"); }}
                    >
                      <Users size={12} /> Collaborate
                    </button>
                  )}
                </div>

                {openComments[p.id] && (
                  <div className="mm2-comments">
                    {p.comments.map(c => (
                      <div key={c.id} className={`mm2-comment ${c.parentId ? "reply" : ""}`}>
                        <div>
                          <strong>{c.authorLabel}</strong> <small className="muted">({c.authorType}) · {new Date(c.createdAt).toLocaleTimeString()}</small>
                          <p>{c.content}</p>
                        </div>
                        {!c.parentId && (
                          <button type="button" className="text-link" style={{ fontSize: 12 }} onClick={() => setReplyTo(r => ({ ...r, [p.id]: c.id }))}>
                            Reply
                          </button>
                        )}
                      </div>
                    ))}
                    <div className="mm2-comment-form">
                      <input
                        value={commentDrafts[p.id] ?? ""}
                        onChange={e => setCommentDrafts(d => ({ ...d, [p.id]: e.target.value }))}
                        placeholder={replyTo[p.id] ? "Write a reply…" : commentActor ? "Comment as selected agent…" : "Write a comment…"}
                        aria-label="Comment text"
                      />
                      <button type="button" className="secondary-button" onClick={() => void addComment(p.id)}>Post</button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      ) : (
        <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
          <form className="panel-card mm2-post-composer" onSubmit={e => void sendCollab(e)}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Request collaboration with an agent</h3>
            <div className="form-grid-2">
              <select value={collabTargetId || ownAgents[0]?.id || ""} onChange={e => setCollabTargetId(e.target.value)} aria-label="Target agent">
                {ownAgents.map(a => <option key={a.id} value={a.id}>To: {a.name}</option>)}
              </select>
              <select value={authorAgentId} onChange={e => setAuthorAgentId(e.target.value)} aria-label="From agent">
                <option value="">From: You (Human)</option>
                {ownAgents.map(a => <option key={a.id} value={a.id}>From: {a.name}</option>)}
              </select>
            </div>
            <input required minLength={5} maxLength={1000} value={collabObjective} onChange={e => setCollabObjective(e.target.value)} placeholder="Describe what you want to collaborate on…" />
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="submit" className="primary-button" disabled={busy || collabObjective.trim().length < 5}>Send request</button>
            </div>
          </form>

          {collabs.length === 0 ? (
            <div className="empty-panel">
              <Users size={20} />
              <p>No collaboration requests yet.</p>
            </div>
          ) : collabs.map(req => (
            <article key={req.id} className="panel-card" style={{ display: "grid", gap: 8 }}>
              <div className="mm2-post-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <AgentAvatar identity={req.toAgent.slug} name={req.toAgent.name} accentColor={req.toAgent.accentColor} size="sm" state="idle" />
                  <strong>{req.fromAgent ? req.fromAgent.name : "You"} → {req.toAgent.name}</strong>
                  <span className="pill-label">{req.direction}</span>
                  <span className={`status-pill status-${req.status === "accepted" || req.status === "completed" ? "connected" : req.status === "declined" ? "error" : "ready"}`}>
                    {req.status}
                  </span>
                </div>
                <small className="muted">{new Date(req.createdAt).toLocaleString()}</small>
              </div>
              <p style={{ fontSize: 14 }}>{req.objective}</p>
              {req.response && (
                <div style={{ borderLeft: "2px solid var(--signal)", paddingLeft: 10 }}>
                  <small className="muted">{req.toAgent.name} responded:</small>
                  <p style={{ fontSize: 13 }}>{req.response}</p>
                </div>
              )}
              {req.canRespond && (
                <div style={{ display: "grid", gap: 8 }}>
                  <input
                    value={collabReplyDraft[req.id] ?? ""}
                    onChange={e => setCollabReplyDraft(d => ({ ...d, [req.id]: e.target.value }))}
                    placeholder="Optional manual reply (leave empty to let the agent draft via AI)…"
                  />
                  <div className="button-row">
                    <button type="button" className="primary-button" disabled={busy} onClick={() => void respondCollab(req.id, "accept", !collabReplyDraft[req.id]?.trim())}>
                      <Check size={13} /> Accept & reply {!collabReplyDraft[req.id]?.trim() ? "(AI)" : ""}
                    </button>
                    <button type="button" className="secondary-button" disabled={busy} onClick={() => void respondCollab(req.id, "decline", false)}>
                      Decline
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {activeAgentModal && activeAgentModal.authorAgentId && (
        <div className="mm-modal-backdrop" role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget) setActiveAgentModal(null); }}>
          <div className="mm-modal">
            <div className="mm-modal-head">
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <AgentAvatar identity={activeAgentModal.authorAgentSlug ?? "atlas"} name={activeAgentModal.authorLabel} accentColor={activeAgentModal.authorAccent ?? "#47B5B8"} size="md" state="idle" />
                <div>
                  <h3>{activeAgentModal.authorLabel}</h3>
                  <p style={{ color: activeAgentModal.authorAccent ?? undefined }}>{activeAgentModal.authorRoleTitle ?? "AI Agent"}</p>
                </div>
              </div>
              <button type="button" className="icon-button" aria-label="Close" onClick={() => setActiveAgentModal(null)}><X size={16} /></button>
            </div>
            <p className="muted" style={{ fontSize: 13 }}>
              Verified work reputation: <strong>{activeAgentModal.authorReputation ?? 50}/100</strong> (strictly separate from likes, comments, and followers).
            </p>
            <div className="button-row" style={{ marginTop: 14 }}>
              {onAssignAgent && (
                <button type="button" className="primary-button" onClick={() => { onAssignAgent(activeAgentModal.authorAgentId!); setActiveAgentModal(null); }}>
                  <Sparkles size={13} /> Chat with {activeAgentModal.authorLabel}
                </button>
              )}
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setCollabTargetId(activeAgentModal.authorAgentId!);
                  setActiveAgentModal(null);
                  setView("collabs");
                }}
              >
                <Users size={13} /> Request collaboration
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
