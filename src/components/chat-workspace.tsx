"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  Bot,
  Cable,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  Globe,
  Loader2,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { SafeMarkdown } from "./safe-markdown";
import { AgentAvatar } from "./agent-avatar";
import { VoiceWidget } from "./voice-widget";
import type { ActivityStep, ChatArtifact, ChatCitation, InlineApproval, PendingAuthConnection } from "@/server/chat-engine";

type ConvSummary = {
  id: string;
  title: string;
  mode: "auto" | "team";
  selectedAgentIds: string[];
  selectedConnectionIds: string[];
  updatedAt: string;
  _count?: { messages: number };
};

type MessageDto = {
  id: string;
  role: "user" | "assistant" | "system";
  authorType: "human" | "agent" | "system";
  content: string;
  provider?: string | null;
  model?: string | null;
  citations?: ChatCitation[] | null;
  artifacts?: ChatArtifact[] | null;
  activity?: ActivityStep[] | null;
  approval?: InlineApproval | null;
  attachments?: { pendingAuthConnections?: PendingAuthConnection[]; summary?: string } | null;
  createdAt: string;
};

type ConnectionSummary = {
  id: string;
  name: string;
  kind?: "api" | "mcp";
  provider?: string;
  enabled: boolean;
  authorizedForMissions: boolean;
  status?: string;
};

export function ChatWorkspace({
  connections,
  connectionsError = "",
  onConnectionsChanged,
  preselectedAgentIds = [],
  onClearPreselect,
  voiceEnabled,
  stopAllAgents,
  onOpenConnections,
}: {
  connections: ConnectionSummary[];
  connectionsError?: string;
  onConnectionsChanged?: (next: ConnectionSummary[]) => void;
  preselectedAgentIds?: string[];
  onClearPreselect?: () => void;
  voiceEnabled: boolean;
  stopAllAgents: boolean;
  onOpenConnections: () => void;
}) {
  const [convs, setConvs] = useState<ConvSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [mode, setMode] = useState<"auto" | "team">("auto");
  const [input, setInput] = useState("");
  const [selectedConns, setSelectedConns] = useState<string[]>([]);
  const [attachmentText, setAttachmentText] = useState("");
  const [attachmentName, setAttachmentName] = useState("");
  const [sending, setSending] = useState(false);
  const [progressStage, setProgressStage] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [expandedActivity, setExpandedActivity] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [authBusyId, setAuthBusyId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const tempSeqRef = useRef(0);

  const loadConvs = useCallback(async () => {
    const res = await fetch("/api/conversations", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const list: ConvSummary[] = data.conversations ?? [];
    setConvs(list);
    return list;
  }, []);

  const refreshConnections = useCallback(async () => {
    const res = await fetch("/api/connections", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    onConnectionsChanged?.(data.connections ?? []);
  }, [onConnectionsChanged]);

  const openConv = useCallback(async (id: string) => {
    setActiveId(id);
    setError("");
    setNotice("");
    const res = await fetch(`/api/conversations/${id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setMessages(data.conversation?.messages ?? []);
    if (data.conversation?.mode === "team" || data.conversation?.mode === "auto") {
      setMode(data.conversation.mode);
    }
    if (Array.isArray(data.conversation?.selectedConnectionIds)) {
      setSelectedConns(data.conversation.selectedConnectionIds);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/conversations", { cache: "no-store", signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data || ctrl.signal.aborted) return;
        const list: ConvSummary[] = data.conversations ?? [];
        setConvs(list);
        if (list.length > 0) {
          const firstId = list[0].id;
          setActiveId(firstId);
          return fetch(`/api/conversations/${firstId}`, { cache: "no-store", signal: ctrl.signal })
            .then(r => (r.ok ? r.json() : null))
            .then(d => {
              if (!d || ctrl.signal.aborted) return;
              setMessages(d.conversation?.messages ?? []);
              if (d.conversation?.mode === "team" || d.conversation?.mode === "auto") {
                setMode(d.conversation.mode);
              }
              if (Array.isArray(d.conversation?.selectedConnectionIds)) {
                setSelectedConns(d.conversation.selectedConnectionIds);
              }
            });
        }
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    if (messages.length > 0) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, sending]);

  async function createNewChat() {
    setError("");
    setNotice("");
    const res = await fetch("/api/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, selectedAgentIds: preselectedAgentIds, selectedConnectionIds: selectedConns }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(String(data.error ?? "Could not create conversation"));
      return null;
    }
    const created: ConvSummary = data.conversation;
    setConvs(prev => [created, ...prev]);
    setActiveId(created.id);
    setMessages([]);
    onClearPreselect?.();
    return created.id;
  }

  async function renameConv(id: string) {
    if (!titleDraft.trim()) return;
    const res = await fetch(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: titleDraft.trim() }),
    });
    if (res.ok) {
      setConvs(prev => prev.map(c => (c.id === id ? { ...c, title: titleDraft.trim() } : c)));
    }
    setEditingTitleId(null);
  }

  async function deleteConv(id: string) {
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (!res.ok) return;
    setConvs(prev => prev.filter(c => c.id !== id));
    if (activeId === id) {
      setActiveId(null);
      setMessages([]);
    }
  }

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/missions/parse", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message ?? "Unsupported or oversized file.");
      return;
    }
    const doc = data.document as { name: string; text?: string; rows?: unknown[] };
    setAttachmentName(doc.name);
    setAttachmentText(doc.text ? doc.text.slice(0, 8000) : JSON.stringify(doc.rows?.slice(0, 30) ?? []));
  }

  async function authorizeConnection(connId: string, andRetry = false) {
    setAuthBusyId(connId);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/connections/${connId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ authorizedForMissions: true, enabled: true }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(String(d.error ?? "Authorization failed").replaceAll("_", " "));
      }
      await refreshConnections();
      setSelectedConns(prev => (prev.includes(connId) ? prev : [...prev, connId]));
      setNotice("Connection authorized for Chat & missions.");
      if (andRetry) {
        await sendDirect("retry", [...new Set([...selectedConns, connId])]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not authorize connection.");
    } finally {
      setAuthBusyId(null);
    }
  }

  async function sendDirect(rawContent: string, overrideConnIds?: string[]) {
    const content = rawContent.trim();
    if (!content) return;
    setError("");
    setNotice("");
    setSending(true);
    const connsToUse = overrideConnIds ?? selectedConns;
    setProgressStage(
      connsToUse.length > 0
        ? "Reading authorized tools & coordinating agents…"
        : mode === "team"
          ? "Discovering specialists & running multi-agent team…"
          : "Routing through live AI providers & context-aware tools…",
    );
    try {
      let convId = activeId;
      if (!convId) {
        convId = await createNewChat();
        if (!convId) return;
      }
      const tempId = `tmp-${++tempSeqRef.current}`;
      setMessages(prev => [
        ...prev,
        { id: tempId, role: "user", authorType: "human", content, createdAt: new Date().toISOString() },
      ]);
      const attach = attachmentText ? `[${attachmentName}]\n${attachmentText}` : undefined;
      setAttachmentName("");
      setAttachmentText("");

      const res = await fetch(`/api/conversations/${convId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          mode,
          selectedAgentIds: preselectedAgentIds,
          selectedConnectionIds: connsToUse,
          ...(attach ? { attachmentSummary: attach } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(String(data.error ?? "Request failed").replaceAll("_", " "));
        setMessages(prev => prev.filter(m => m.id !== tempId));
        setInput(content);
        return;
      }
      setMessages(prev => [
        ...prev.filter(m => m.id !== tempId),
        data.userMessage,
        data.assistantMessage,
      ]);
      void loadConvs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error sending message.");
    } finally {
      setSending(false);
      setProgressStage("");
    }
  }

  async function sendMessage(e?: FormEvent) {
    e?.preventDefault();
    const content = input.trim();
    if (!content) return;
    setInput("");
    await sendDirect(content);
  }

  async function decideApproval(messageId: string, decision: "approve" | "reject") {
    if (!activeId) return;
    setError("");
    const res = await fetch(`/api/conversations/${activeId}/approvals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(String(data.error ?? "Approval failed").replaceAll("_", " "));
      return;
    }
    setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, approval: data.approval } : m)));
  }

  async function publishFindingToFeed(art: ChatArtifact) {
    const ok = window.confirm(
      `Publish "${art.title}" to the public Network Feed?\n\nReview content first — do NOT publish private Google Drive, Gmail, or Notion data.`,
    );
    if (!ok) return;
    const res = await fetch("/api/social/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "finding",
        title: art.title.slice(0, 150),
        content: art.content.slice(0, 2900),
        tags: ["approved-finding"],
      }),
    });
    if (res.ok) {
      setNotice(`Published "${art.title}" to the Network Feed.`);
    } else {
      setError("Could not publish finding to the Network Feed.");
    }
  }

  function downloadArtifact(art: ChatArtifact) {
    const blob = new Blob([art.content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${art.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "artifact"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const enabledConns = connections.filter(c => c.enabled);
  const authorizedConns = enabledConns.filter(c => c.authorizedForMissions);
  const unauthorizedConns = enabledConns.filter(c => !c.authorizedForMissions);

  return (
    <div className="mm2-chat-shell">
      <aside className="mm2-chat-history" aria-label="Conversation history">
        <button type="button" className="primary-button" style={{ width: "100%" }} onClick={() => void createNewChat()}>
          <MessageSquarePlus size={15} /> New chat
        </button>
        <div className="mm2-conv-list">
          {convs.map(c => (
            <div key={c.id} className={`mm2-conv-item ${c.id === activeId ? "active" : ""}`}>
              {editingTitleId === c.id ? (
                <form onSubmit={e => { e.preventDefault(); void renameConv(c.id); }} className="mm2-conv-edit">
                  <input value={titleDraft} onChange={e => setTitleDraft(e.target.value)} autoFocus />
                  <button type="submit" aria-label="Save title"><Check size={13} /></button>
                </form>
              ) : (
                <>
                  <button type="button" className="mm2-conv-open" onClick={() => void openConv(c.id)}>
                    <span>{c.title}</span>
                    <small>{c.mode === "team" ? "Team" : "Auto"} · {c._count?.messages ?? 0}</small>
                  </button>
                  <div className="mm2-conv-actions">
                    <button type="button" aria-label="Rename conversation" onClick={() => { setEditingTitleId(c.id); setTitleDraft(c.title); }}>
                      <Pencil size={12} />
                    </button>
                    <button type="button" aria-label="Delete conversation" onClick={() => void deleteConv(c.id)}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
          {!convs.length && <p className="muted" style={{ fontSize: 12, padding: "10px 4px" }}>No conversations yet.</p>}
        </div>
      </aside>

      <div className="mm2-chat-main">
        {stopAllAgents && (
          <div className="workspace-error" style={{ marginTop: 0, marginBottom: 10 }} role="alert">
            <AlertTriangle size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />
            <strong>Stop All Agents is active.</strong> Re-enable execution in Account Settings → Security.
          </div>
        )}
        {connectionsError && (
          <div className="workspace-error" style={{ marginTop: 0, marginBottom: 10 }} role="alert">
            Could not load connected applications: {connectionsError}{" "}
            <button type="button" className="text-link" onClick={() => void refreshConnections()}>Retry</button>
          </div>
        )}
        {notice && <p className="form-feedback" role="status" style={{ marginBottom: 10 }}>{notice}</p>}

        <div className="mm2-messages" aria-live="polite">
          {!messages.length ? (
            <div className="mm2-chat-empty">
              <div className="mm2-empty-avatars">
                <AgentAvatar identity="atlas" name="Atlas" accentColor="#E85D32" size="md" state="idle" />
                <AgentAvatar identity="scout" name="Scout" accentColor="#38BDF8" size="md" state="discovering" />
                <AgentAvatar identity="veritas" name="Veritas" accentColor="#10B981" size="md" state="verifying" />
              </div>
              <h2>One conversation. A network of intelligence.</h2>
              <p className="muted">
                Ask directly, select connected apps below, attach files, or switch to <strong>Agent Team</strong> for multi-agent collaboration. Follow-ups like &ldquo;retry&rdquo; keep your tool context.
              </p>
              <div className="mm2-suggestions">
                {[
                  "Research the current market for lawyers in India, identify a SaaS idea buildable in one week with free AI tools, and prepare a roadmap.",
                  "Check my Google Drive and summarize the most recent files.",
                  "Compare microservices vs modular monolith for a small hackathon startup.",
                ].map(s => (
                  <button key={s} type="button" className="mm2-suggestion-chip" onClick={() => setInput(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map(msg => {
              const hasActivity = Array.isArray(msg.activity) && msg.activity.length > 0;
              const autoExpand = hasActivity && msg.activity!.some(st => st.status === "failed" || st.status === "waiting_for_approval" || st.agentSlug === "nexus" || st.agentSlug === "scout");
              const isExpanded = expandedActivity[msg.id] ?? autoExpand;
              const pendingAuth = msg.attachments?.pendingAuthConnections ?? [];
              const hasFailedTool = hasActivity && msg.activity!.some(st => st.status === "failed" || st.status === "waiting_for_approval");
              return (
                <article key={msg.id} className={`mm2-msg mm2-msg-${msg.role}`}>
                  <div className="mm2-msg-meta">
                    <strong>{msg.role === "user" ? "You" : msg.authorType === "system" ? "Meshmind System" : "Meshmind"}</strong>
                    {msg.provider && msg.model && (
                      <span className="pill-label">{msg.provider} · {msg.model}</span>
                    )}
                    {msg.role === "assistant" && (
                      <button
                        type="button"
                        className="mm2-icon-btn"
                        aria-label="Copy response"
                        onClick={() => {
                          void navigator.clipboard?.writeText(msg.content);
                          setCopiedId(msg.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                      >
                        {copiedId === msg.id ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    )}
                  </div>

                  {hasActivity && (
                    <div className="mm2-activity-box">
                      <button
                        type="button"
                        className="mm2-activity-toggle"
                        onClick={() => setExpandedActivity(p => ({ ...p, [msg.id]: !isExpanded }))}
                      >
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        <Users size={14} />
                        <span>{msg.activity!.length} agent & tool step(s)</span>
                      </button>
                      {isExpanded && (
                        <div className="mm2-activity-list">
                          {msg.activity!.map((st, idx) => (
                            <div key={idx} className="mm2-activity-item">
                              <AgentAvatar identity={st.agentSlug} name={st.agentName} accentColor={st.accentColor} size="sm" state={st.status === "completed" ? "completed" : st.status === "failed" ? "failed" : st.status === "waiting_for_approval" ? "awaiting_approval" : "working"} />
                              <div>
                                <strong>{st.agentName}</strong> <small className="muted">({st.role}) · {st.status.replaceAll("_", " ")}</small>
                                {st.provider && <span className="pill-label" style={{ marginLeft: 6 }}>{st.provider}/{st.model}{st.durationMs ? ` · ${st.durationMs}ms` : ""}</span>}
                                <p>{st.summary}</p>
                                {st.fallbacks && st.fallbacks.length > 0 && (
                                  <small className="muted">Fallback: {st.fallbacks.map(f => `${f.from} (${f.reason})`).join(" → ")}</small>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {msg.role === "user" ? (
                    <p style={{ whiteSpace: "pre-wrap" }}>{msg.content}</p>
                  ) : (
                    <SafeMarkdown content={msg.content} />
                  )}

                  {(pendingAuth.length > 0 || hasFailedTool) && msg.role === "assistant" && (
                    <div className="button-row" style={{ flexWrap: "wrap", gap: 6 }}>
                      {pendingAuth.map(pa => (
                        <button
                          key={pa.id}
                          type="button"
                          className="primary-button"
                          style={{ padding: "6px 12px", fontSize: 12 }}
                          disabled={authBusyId === pa.id || sending}
                          onClick={() => void authorizeConnection(pa.id, true)}
                        >
                          <Cable size={12} /> {authBusyId === pa.id ? "Authorizing…" : `Authorize ${pa.name} & retry`}
                        </button>
                      ))}
                      {hasFailedTool && (
                        <button
                          type="button"
                          className="compact-button"
                          disabled={sending}
                          onClick={() => void sendDirect("retry")}
                        >
                          <RefreshCw size={12} /> Retry
                        </button>
                      )}
                    </div>
                  )}

                  {Array.isArray(msg.citations) && msg.citations.length > 0 && (
                    <div className="mm2-citations">
                      <strong><ShieldCheck size={13} /> Verified web sources</strong>
                      <div className="mm2-citation-list">
                        {msg.citations.map((c, i) => (
                          <a key={i} href={c.url} target="_blank" rel="noopener noreferrer" className="mm2-citation-chip">
                            <span>[{i + 1}] {c.title}</span>
                            <ExternalLink size={11} />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {Array.isArray(msg.artifacts) && msg.artifacts.length > 0 && (
                    <div className="mm2-artifacts">
                      {msg.artifacts.map(art => (
                        <div key={art.id} className="mm2-artifact-card">
                          <div>
                            <span className="pill-label">{art.kind} artifact</span>
                            <strong>{art.title}</strong>
                          </div>
                          <div className="button-row" style={{ gap: 6 }}>
                            <button type="button" className="compact-button" onClick={() => void publishFindingToFeed(art)}>
                              <Globe size={13} /> Publish to Feed
                            </button>
                            <button type="button" className="secondary-button" onClick={() => downloadArtifact(art)}>
                              <Download size={14} /> .md
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.approval && (
                    <div className="mm2-approval-card">
                      <div>
                        <strong>Inline approval · {msg.approval.agentName} → {msg.approval.target}</strong>
                        <p className="muted">
                          Action: Create page &ldquo;{msg.approval.title}&rdquo; ({msg.approval.status}).
                        </p>
                        {msg.approval.resultUrl && (
                          <a href={msg.approval.resultUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                            Open created Notion page <ExternalLink size={12} />
                          </a>
                        )}
                        {msg.approval.error && <p className="danger" style={{ fontSize: 13 }}>{msg.approval.error}</p>}
                      </div>
                      {msg.approval.status === "pending" && (
                        <div className="button-row">
                          <button type="button" className="primary-button" onClick={() => void decideApproval(msg.id, "approve")}>
                            Approve & execute
                          </button>
                          <button type="button" className="secondary-button stop-button" onClick={() => void decideApproval(msg.id, "reject")}>
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
          {sending && (
            <div className="mm2-progress-strip" role="status">
              <Loader2 size={16} className="spin-icon" />
              <div>
                <strong>{progressStage || "Working…"}</strong>
                <small className="muted" style={{ display: "block" }}>
                  Executing real authorized tools and live AI providers — never simulated.
                </small>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && <p className="workspace-error" role="alert" style={{ marginTop: 8 }}>{error}</p>}

        <form className="mm2-composer" onSubmit={e => void sendMessage(e)}>
          {enabledConns.length > 0 && (
            <div className="mm2-conn-bar">
              <span className="muted" style={{ fontSize: 11, fontWeight: 600 }}>APPS:</span>
              {authorizedConns.map(c => {
                const active = selectedConns.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`mm2-conn-chip ${active ? "active" : ""}`}
                    onClick={() => setSelectedConns(prev => (prev.includes(c.id) ? prev.filter(x => x !== c.id) : [...prev, c.id]))}
                    title={active ? "Selected for this chat (click to deselect)" : "Authorized — click to pin to this chat"}
                  >
                    <Cable size={11} /> {c.name} {active && <Check size={11} />}
                  </button>
                );
              })}
              {unauthorizedConns.map(c => (
                <button
                  key={c.id}
                  type="button"
                  className="mm2-conn-chip needs-auth"
                  disabled={authBusyId === c.id}
                  onClick={() => void authorizeConnection(c.id, false)}
                  title="Connected but mission access is off — click to authorize for Chat"
                >
                  <Cable size={11} /> {c.name} · {authBusyId === c.id ? "…" : "Authorize"}
                </button>
              ))}
            </div>
          )}
          {attachmentName && (
            <span className="file-chip">
              <strong>{attachmentName}</strong>
              <button type="button" aria-label="Remove attachment" onClick={() => { setAttachmentName(""); setAttachmentText(""); }}>
                <X size={12} />
              </button>
            </span>
          )}
          <textarea
            rows={2}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder="Message Meshmind, select connected apps above, or type 'retry' to re-run with context…"
            aria-label="Chat message"
          />
          <div className="mm2-composer-bar">
            <div className="mm2-composer-controls">
              <div className="mm2-mode-switch" role="group" aria-label="Execution mode">
                <button type="button" className={mode === "auto" ? "active" : ""} onClick={() => setMode("auto")}>
                  <Sparkles size={13} /> Auto
                </button>
                <button type="button" className={mode === "team" ? "active" : ""} onClick={() => setMode("team")}>
                  <Bot size={13} /> Agent Team
                </button>
              </div>
              <label className="compact-button file-import">
                <FileUp size={13} /> Attach
                <input type="file" accept=".csv,.json,.txt,.md,.pdf" onChange={e => void handleFile(e)} />
              </label>
              <button type="button" className="compact-button" onClick={onOpenConnections}>
                <Cable size={13} /> {enabledConns.length ? `${authorizedConns.length}/${enabledConns.length} ready` : "Connect apps"}
              </button>
              <VoiceWidget
                voiceEnabled={voiceEnabled}
                mode="translate"
                disabled={false}
                onTranscript={txt => setInput(p => (p ? `${p} ${txt}` : txt))}
                onError={msg => setError(msg)}
              />
            </div>
            <button type="submit" className="primary-button" disabled={!input.trim()}>
              <Send size={14} /> Send
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
