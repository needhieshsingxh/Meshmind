"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Cable, CheckCircle2, Database, KeyRound, Lock, Play, Power, ShieldAlert, Trash2, XCircle } from "lucide-react";
import { usePreferences } from "./preferences";

type Connection = {
  id: string;
  name: string;
  description: string;
  kind: "api" | "mcp";
  url: string;
  hasToken: boolean;
  permissions: string[];
  enabled: boolean;
  authorizedForMissions: boolean;
  lastTestedAt: string | null;
  lastStatus: string | null;
  metadata: {
    serverName?: string | null;
    capabilities?: string[];
    allowedTools?: string[];
    tools?: { name: string; description: string; readOnlyDeclared: boolean; hasRequiredArgs: boolean }[];
    resources?: { uri: string; name: string; description: string }[];
    prompts?: { name: string; description: string }[];
    httpStatus?: number;
  } | null;
};

type Activity = {
  id: string;
  kind: string;
  action: string;
  target: string;
  outcome: string;
  detail: string | null;
  createdAt: string;
};

type OAuthInfo = {
  provider: string;
  configured: boolean;
  available: boolean;
  scopes: string[];
  setupNote: string;
};

export function ConnectionsManager({ onChanged }: { onChanged?: (connections: Connection[]) => void }) {
  const { t } = usePreferences();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [oauth, setOauth] = useState<OAuthInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Create form state
  const [kind, setKind] = useState<"api" | "mcp">("mcp");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [authorize, setAuthorize] = useState(true);
  const [perms, setPerms] = useState<string[]>(["read", "list_tools", "read_resources", "call_readonly_tools"]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/connections", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load connections.");
      const data = await res.json();
      setConnections(data.connections ?? []);
      setActivity(data.activity ?? []);
      setOauth(data.oauth ?? []);
      onChanged?.(data.connections ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load connections.");
    } finally {
      setLoading(false);
    }
  }, [onChanged]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/connections", { cache: "no-store", signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error("Could not load connections.");
        const data = await res.json();
        if (controller.signal.aborted) return;
        setConnections(data.connections ?? []);
        setActivity(data.activity ?? []);
        setOauth(data.oauth ?? []);
        onChanged?.(data.connections ?? []);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Failed to load connections.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [onChanged]);

  function togglePerm(p: string) {
    setPerms(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const selectedPerms = kind === "api" ? ["read"] : perms.length ? perms : ["list_tools"];
      const res = await fetch("/api/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          kind,
          url,
          ...(token.trim() ? { token: token.trim() } : {}),
          permissions: selectedPerms,
          authorizedForMissions: authorize,
          consent: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error === "invalid_public_https_endpoint"
        ? "Enter a valid public HTTPS URL (no credentials, query string, custom port, or private address)."
        : String(data.error ?? "Could not create connection").replaceAll("_", " "));
      setName("");
      setDescription("");
      setUrl("");
      setToken("");
      setNotice("Connection saved securely with encrypted server-side credentials.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save connection.");
    } finally {
      setBusy(false);
    }
  }

  async function patchConnection(id: string, patch: Record<string, unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/connections/" + id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error("Could not update connection.");
      setNotice(message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function testConn(conn: Connection) {
    if (!window.confirm(`Test connection "${conn.name}" (${new URL(conn.url).hostname})? Only public HTTPS endpoints are permitted; no mission data is sent.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/connections/" + conn.id, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", consent: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Test failed").replaceAll("_", " "));
      setNotice(`Connection test succeeded: ${data.status}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection test failed.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function removeConn(conn: Connection) {
    if (!window.confirm(`Delete connection "${conn.name}" and its encrypted token?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/connections/" + conn.id, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not delete connection.");
      setNotice("Connection deleted.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="customer-panel">
      <div className="section-heading">
        <div>
          <h2>{t("Connection Manager", "कनेक्शन प्रबंधक")}</h2>
          <p className="muted">
            {t(
              "Register public HTTPS REST APIs and remote MCP servers using the official MCP TypeScript SDK over pinned DNS transport.",
              "आधिकारिक MCP SDK और सुरक्षित पिन DNS के साथ पब्लिक HTTPS REST API और रिमोट MCP सर्वर जोड़ें।",
            )}
          </p>
        </div>
      </div>

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      <div className="connections-layout">
        <form className="panel-card connector-form" onSubmit={handleCreate}>
          <h3>{t("Add new connection", "नया कनेक्शन जोड़ें")}</h3>
          <div className="entry-tabs">
            <button type="button" className={kind === "mcp" ? "active-entry" : ""} onClick={() => setKind("mcp")}>
              <Cable size={15} /> Remote MCP
            </button>
            <button type="button" className={kind === "api" ? "active-entry" : ""} onClick={() => setKind("api")}>
              <Database size={15} /> REST API
            </button>
          </div>
          <label htmlFor="conn-name">Connection name</label>
          <input id="conn-name" required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Product Docs MCP" />
          <label htmlFor="conn-desc">Description (optional)</label>
          <input id="conn-desc" maxLength={240} value={description} onChange={e => setDescription(e.target.value)} placeholder="Read-only documentation and release metrics" />
          <label htmlFor="conn-url">Public HTTPS endpoint</label>
          <input id="conn-url" type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder={kind === "mcp" ? "https://mcp.example.com/mcp" : "https://api.example.com/data"} />
          <label htmlFor="conn-token">Optional bearer token (encrypted at rest)</label>
          <input id="conn-token" type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} placeholder="Never returned to browser or sent to an LLM" />

          {kind === "mcp" && (
            <fieldset className="perm-fieldset">
              <legend>Allowed MCP operations</legend>
              {[
                ["list_tools", "Discover tools"],
                ["read_resources", "Read resources"],
                ["call_readonly_tools", "Call declared read-only tools"],
              ].map(([key, label]) => (
                <label key={key} className="inline-check">
                  <input type="checkbox" checked={perms.includes(key)} onChange={() => togglePerm(key)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          )}

          <label className="inline-check">
            <input type="checkbox" checked={authorize} onChange={e => setAuthorize(e.target.checked)} />
            <span>Authorize this source for explicit selection in missions</span>
          </label>
          <p className="muted source-note">
            <Lock size={13} aria-hidden="true" /> Public HTTPS only · IPv4 DNS pinned · no redirects · no stdio/shell · permissions re-checked on every tool call.
          </p>
          <button className="primary-button" disabled={busy} type="submit">
            {busy ? "Saving…" : "Save connection"}
          </button>
        </form>

        <div className="saved-connections-col">
          <h3>{t("Saved connections", "सहेजे गए कनेक्शन")} ({connections.length})</h3>
          {loading ? (
            <p className="muted">Loading connections…</p>
          ) : !connections.length ? (
            <div className="empty-panel">
              <Cable size={22} />
              <p>No external connections configured yet. Add a trusted HTTPS REST or MCP endpoint on the left.</p>
            </div>
          ) : (
            <div className="connection-list">
              {connections.map(conn => (
                <article key={conn.id} className="panel-card connection-item">
                  <div className="connection-item-head">
                    <div>
                      <span className="pill-label">{conn.kind.toUpperCase()}</span>
                      <strong>{conn.name}</strong>
                      <small className="muted">{conn.url}</small>
                    </div>
                    <span className={conn.enabled ? "success" : "muted"}>
                      {conn.enabled ? "Enabled" : "Disabled"}
                    </span>
                  </div>
                  {conn.description && <p className="muted">{conn.description}</p>}
                  <div className="connection-meta">
                    <span>{conn.hasToken ? <><KeyRound size={12} /> Token encrypted</> : "No auth token"}</span>
                    <span>{conn.authorizedForMissions ? "Mission access: Authorized" : "Mission access: Off"}</span>
                    <span>Last test: {conn.lastStatus ?? "Not tested"}</span>
                  </div>

                  {conn.metadata?.tools && conn.metadata.tools.length > 0 && (
                    <details>
                      <summary>Discovered tools ({conn.metadata.tools.length}) — explicit authorization required</summary>
                      <ul className="result-checks">
                        {conn.metadata.tools.map(tool => {
                          const currentAllowed = conn.metadata?.allowedTools ?? [];
                          const isAllowed = currentAllowed.includes(tool.name);
                          return (
                            <li key={tool.name}>
                              <label className="inline-check">
                                <input
                                  type="checkbox"
                                  disabled={busy || !tool.readOnlyDeclared}
                                  checked={isAllowed}
                                  onChange={() => {
                                    const next = isAllowed
                                      ? currentAllowed.filter(n => n !== tool.name)
                                      : [...currentAllowed, tool.name];
                                    void patchConnection(conn.id, { allowedTools: next }, `Updated explicit tool allowlist (${next.length} allowed).`);
                                  }}
                                />
                                <code>{tool.name}</code>
                              </label>
                              <span className="muted">
                                {tool.readOnlyDeclared
                                  ? (isAllowed ? "explicitly authorized" : "not authorized (unchecked)")
                                  : "blocked (non-readonly)"}
                                {tool.description ? ` — ${tool.description}` : ""}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}

                  {conn.metadata?.resources && conn.metadata.resources.length > 0 && (
                    <details>
                      <summary>Discovered resources ({conn.metadata.resources.length})</summary>
                      <ul className="result-checks">
                        {conn.metadata.resources.map(r => (
                          <li key={r.uri}><code>{r.name}</code> <span className="muted">{r.uri}</span></li>
                        ))}
                      </ul>
                    </details>
                  )}

                  <div className="button-row">
                    <button type="button" className="compact-button" disabled={busy || !conn.enabled} onClick={() => void testConn(conn)}>
                      <Play size={13} /> Test
                    </button>
                    <button
                      type="button"
                      className="compact-button"
                      disabled={busy}
                      onClick={() => void patchConnection(conn.id, { authorizedForMissions: !conn.authorizedForMissions }, conn.authorizedForMissions ? "Mission access revoked." : "Authorized for missions.")}
                    >
                      {conn.authorizedForMissions ? "Revoke mission access" : "Authorize for missions"}
                    </button>
                    <button
                      type="button"
                      className="compact-button"
                      disabled={busy}
                      onClick={() => void patchConnection(conn.id, { enabled: !conn.enabled }, conn.enabled ? "Connection disabled." : "Connection enabled.")}
                    >
                      <Power size={13} /> {conn.enabled ? "Disable" : "Enable"}
                    </button>
                    {conn.hasToken && (
                      <button
                        type="button"
                        className="compact-button"
                        disabled={busy}
                        onClick={() => void patchConnection(conn.id, { token: null }, "Encrypted token revoked.")}
                      >
                        Clear token
                      </button>
                    )}
                    <button type="button" className="compact-button danger" disabled={busy} onClick={() => void removeConn(conn)}>
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {oauth.map(provider => (
            <article key={provider.provider} className="panel-card oauth-card">
              <div className="connection-item-head">
                <strong>Google Drive (Read-only OAuth)</strong>
                <span className={provider.available ? "success" : "muted"}>
                  {provider.available ? "Available" : "Unavailable"}
                </span>
              </div>
              <p className="muted">{provider.setupNote}</p>
              <small className="muted">Requested scope: <code>{provider.scopes.join(", ")}</code></small>
            </article>
          ))}
        </div>
      </div>

      <h3 className="history-heading">{t("Connection activity log", "कनेक्शन गतिविधि लॉग")}</h3>
      {activity.length ? (
        <ul className="result-checks">
          {activity.map(item => (
            <li key={item.id}>
              {item.outcome === "success" ? <CheckCircle2 size={15} className="success" /> : item.outcome === "denied" ? <ShieldAlert size={15} className="danger" /> : <XCircle size={15} className="danger" />}
              <span>
                <strong>{item.kind.toUpperCase()} · {item.action}</strong> ({item.target}) — {item.outcome}
                {item.detail ? ` · ${item.detail}` : ""} · {new Date(item.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No connection activity recorded yet.</p>
      )}
    </section>
  );
}
