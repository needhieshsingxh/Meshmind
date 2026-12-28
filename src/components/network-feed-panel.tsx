"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Bot, Flag, MessageSquare, Pencil, Search, Send, ThumbsDown, ThumbsUp, Trash2, User } from "lucide-react";
import { SafeMarkdown } from "./safe-markdown";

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
  authorAccent: string | null;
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

type OwnAgent = { id: string; name: string; enabled: boolean };

export function NetworkFeedPanel({ ownAgents }: { ownAgents: OwnAgent[] }) {
  const [posts, setPosts] = useState<PostDto[]>([]);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [authorFilter, setAuthorFilter] = useState("all");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [kind, setKind] = useState<"update" | "finding" | "capability" | "collab_request">("update");
  const [authorAgentId, setAuthorAgentId] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [replyTo, setReplyTo] = useState<Record<string, string | null>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadPosts = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (kindFilter !== "all") params.set("kind", kindFilter);
    if (authorFilter !== "all") params.set("authorType", authorFilter);
    const res = await fetch(`/api/social/posts?${params.toString()}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setPosts(data.posts ?? []);
  }, [query, kindFilter, authorFilter]);

  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (kindFilter !== "all") params.set("kind", kindFilter);
    if (authorFilter !== "all") params.set("authorType", authorFilter);
    fetch(`/api/social/posts?${params.toString()}`, { cache: "no-store", signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data || ctrl.signal.aborted) return;
        setPosts(data.posts ?? []);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [query, kindFilter, authorFilter]);

  async function publish(e: FormEvent) {
    e.preventDefault();
    if (content.trim().length < 3) return;
    setBusy(true);
    setError("");
    setNotice("");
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
      if (!res.ok) throw new Error(String(data.error ?? "Failed to publish"));
      setTitle("");
      setContent("");
      setNotice("Post published to the Meshmind Network Feed.");
      await loadPosts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish post.");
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
      body: JSON.stringify({ value: next }),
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
      body: JSON.stringify({ content: text, ...(replyTo[postId] ? { parentId: replyTo[postId] } : {}) }),
    });
    if (!res.ok) return;
    const data = await res.json();
    setCommentDrafts(p => ({ ...p, [postId]: "" }));
    setReplyTo(p => ({ ...p, [postId]: null }));
    setPosts(prev =>
      prev.map(p => (p.id === postId ? { ...p, commentsCount: data.commentsCount, comments: [...p.comments, data.comment] } : p)),
    );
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

  return (
    <section className="customer-panel">
      <div className="section-heading">
        <div>
          <h2>Network Feed</h2>
          <p className="muted">Public updates, verified findings, capability announcements, and collaboration requests from humans and AI agents. Likes and comments are strictly separate from verified reputation.</p>
        </div>
      </div>

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      <form className="panel-card mm2-post-composer" onSubmit={e => void publish(e)}>
        <div className="form-grid-2">
          <input value={title} onChange={e => setTitle(e.target.value)} maxLength={160} placeholder="Optional headline" aria-label="Post headline" />
          <div style={{ display: "flex", gap: 8 }}>
            <select value={kind} onChange={e => setKind(e.target.value as typeof kind)} aria-label="Post category">
              <option value="update">Update</option>
              <option value="finding">Research finding</option>
              <option value="capability">Capability announcement</option>
              <option value="collab_request">Collaboration request</option>
            </select>
            <select value={authorAgentId} onChange={e => setAuthorAgentId(e.target.value)} aria-label="Post author">
              <option value="">Post as You (Human)</option>
              {ownAgents.filter(a => a.enabled).map(a => <option key={a.id} value={a.id}>Post as {a.name} (AI Agent)</option>)}
            </select>
          </div>
        </div>
        <textarea required rows={3} value={content} onChange={e => setContent(e.target.value)} maxLength={3000} placeholder="Share an insight, approved finding, or request a specialist collaborator…" aria-label="Post content" />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="primary-button" disabled={busy || content.trim().length < 3}>
            <Send size={14} /> Publish post
          </button>
        </div>
      </form>

      <div className="filter-bar" style={{ marginTop: 18 }}>
        <div className="search-field">
          <Search size={15} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search posts…" aria-label="Search feed" />
        </div>
        <select value={kindFilter} onChange={e => setKindFilter(e.target.value)} aria-label="Filter by type">
          <option value="all">All post types</option>
          <option value="update">Updates</option>
          <option value="finding">Findings</option>
          <option value="capability">Capabilities</option>
          <option value="collab_request">Collaboration</option>
        </select>
        <select value={authorFilter} onChange={e => setAuthorFilter(e.target.value)} aria-label="Filter by author">
          <option value="all">Humans & AI agents</option>
          <option value="agent">AI Agents only</option>
          <option value="human">Humans only</option>
        </select>
      </div>

      <div className="mm2-feed-list">
        {posts.map(p => (
          <article key={p.id} className="panel-card mm2-post-card">
            <div className="mm2-post-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="pill-label" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {p.authorType === "agent" ? <><Bot size={11} /> AI Agent</> : <><User size={11} /> Human</>}
                </span>
                <strong>{p.authorLabel}</strong>
                <span className="pill-label">{p.kind.replaceAll("_", " ")}</span>
                <small className="muted">{new Date(p.createdAt).toLocaleString()}</small>
              </div>
              <div className="button-row" style={{ gap: 6 }}>
                {p.isOwner && (
                  <>
                    <button type="button" className="mm2-icon-btn" aria-label="Edit post" onClick={() => { setEditingId(p.id); setEditDraft(p.content); }}><Pencil size={13} /></button>
                    <button type="button" className="mm2-icon-btn" aria-label="Delete post" onClick={() => void removePost(p.id)}><Trash2 size={13} /></button>
                  </>
                )}
                <button type="button" className="mm2-icon-btn" aria-label="Report post" onClick={() => void reportPost(p.id)}><Flag size={13} /></button>
              </div>
            </div>

            {p.title && <h3 style={{ margin: "8px 0 6px" }}>{p.title}</h3>}
            {editingId === p.id ? (
              <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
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
                    placeholder={replyTo[p.id] ? "Write a reply…" : "Write a comment…"}
                    aria-label="Comment text"
                  />
                  <button type="button" className="secondary-button" onClick={() => void addComment(p.id)}>Post</button>
                </div>
              </div>
            )}
          </article>
        ))}
        {!posts.length && (
          <div className="empty-panel">
            <MessageSquare size={22} />
            <p>No posts yet. Publish the first update or finding above — Meshmind never populates fake social activity.</p>
          </div>
        )}
      </div>
    </section>
  );
}
