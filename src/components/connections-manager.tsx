"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Cable,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { CONNECTOR_CATALOG, type ConnectorCatalogEntry, type ConnectorProviderId, type ConnectorStatus } from "@/domain/connector-catalog";
import { ConnectorBrandIcon } from "./connector-brand-icons";
import { usePreferences } from "./preferences";

type Connection = {
  id: string;
  name: string;
  description: string;
  kind: "api" | "mcp";
  provider: ConnectorProviderId;
  url: string;
  authType: "none" | "bearer" | "api_key" | "basic" | "custom_headers";
  authHeaderName: string | null;
  hasToken: boolean;
  hasHeaders: boolean;
  queryParams: Record<string, string> | null;
  selectedResources: string[];
  permissions: string[];
  enabled: boolean;
  authorizedForMissions: boolean;
  status: ConnectorStatus;
  lastTestedAt: string | null;
  lastStatus: string | null;
  metadata: {
    serverName?: string | null;
    capabilities?: string[];
    allowedTools?: string[];
    tools?: { name: string; description: string; readOnlyDeclared: boolean; hasRequiredArgs: boolean }[];
    resources?: { uri: string; name: string; description: string }[];
    prompts?: { name: string; description: string }[];
    availableResources?: { id: string; label: string; detail?: string }[];
    httpStatus?: number;
    previewSample?: string;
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
  oauthConfigured?: boolean;
  credentialsPresent?: boolean;
  routesImplemented?: boolean;
  scopes: string[];
  setupNote: string;
};

type ApiKeyItem = {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

const OAUTH_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "OAuth connected successfully (read-only). Click Test to inspect your items and authorize for missions." },
  denied: { ok: false, text: "OAuth authorization was cancelled or denied in Google sign-in." },
  not_configured: { ok: false, text: "Google OAuth environment variables are not configured on this server." },
  redirect_uri_invalid: { ok: false, text: "OAuth redirect URI does not match the expected /api/integrations/<provider>/callback endpoint." },
  invalid_state: { ok: false, text: "OAuth session expired or state check failed. Start Connect again." },
  token_exchange_failed: { ok: false, text: "Google token exchange failed. Check client secret and authorized redirect URI in Google Cloud Console." },
  scope_mismatch: { ok: false, text: "Requested read-only scope was not granted. Re-run Connect and approve read-only access." },
  failed: { ok: false, text: "OAuth callback failed unexpectedly. Check server logs and retry." },
};

export function ConnectionsManager({ onChanged }: { onChanged?: (connections: Connection[]) => void }) {
  const { t } = usePreferences();
  const onChangedRef = useRef(onChanged);
  useEffect(() => { onChangedRef.current = onChanged; }, [onChanged]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [oauth, setOauth] = useState<OAuthInfo[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [oauthBanner, setOauthBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Modal state for connecting / reconnecting / editing any catalog entry
  const [modalEntry, setModalEntry] = useState<ConnectorCatalogEntry | null>(null);
  const [editingConn, setEditingConn] = useState<Connection | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");
  const [authType, setAuthType] = useState<Connection["authType"]>("bearer");
  const [authHeaderName, setAuthHeaderName] = useState("X-API-Key");
  const [token, setToken] = useState("");
  const [customHeadersText, setCustomHeadersText] = useState("");
  const [queryParamsText, setQueryParamsText] = useState("");
  const [selectedResText, setSelectedResText] = useState("");
  const [authorize, setAuthorize] = useState(true);
  const [perms, setPerms] = useState<string[]>(["read"]);

  // Inbound API key form
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>(["agents:read", "missions:read"]);
  const [freshSecret, setFreshSecret] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [cRes, kRes] = await Promise.all([
        fetch("/api/connections", { cache: "no-store" }),
        fetch("/api/api-keys", { cache: "no-store" }),
      ]);
      if (!cRes.ok) {
        const body = await cRes.json().catch(() => ({}));
        throw new Error(String(body.error ?? `Could not load connections (HTTP ${cRes.status}).`).replaceAll("_", " "));
      }
      const data = await cRes.json();
      setConnections(data.connections ?? []);
      setActivity(data.activity ?? []);
      setOauth(data.oauth ?? []);
      onChangedRef.current?.(data.connections ?? []);
      if (kRes.ok) {
        const kd = await kRes.json();
        setApiKeys(kd.apiKeys ?? []);
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load connections.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthResult = params.get("oauth");
    const oauthErr = params.get("oauth_error");
    if (oauthResult || oauthErr) {
      const key = oauthResult || oauthErr || "failed";
      const mapped = OAUTH_MESSAGES[key] ?? { ok: key === "connected", text: `OAuth returned status: ${key.replaceAll("_", " ")}` };
      const rawProvider = params.get("provider");
      const providerLabel = rawProvider === "gmail" ? "Gmail" : rawProvider === "google_drive" ? "Google Drive" : rawProvider === "notion" ? "Notion" : rawProvider === "github" ? "GitHub" : "OAuth";
      const frame = requestAnimationFrame(() => setOauthBanner({ ok: mapped.ok, text: `${providerLabel}: ${mapped.text}` }));
      params.delete("oauth");
      params.delete("oauth_error");
      params.delete("provider");
      const cleanSearch = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ""));
      return () => cancelAnimationFrame(frame);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetch("/api/connections", { cache: "no-store", signal: controller.signal }),
      fetch("/api/api-keys", { cache: "no-store", signal: controller.signal }),
    ])
      .then(async ([cRes, kRes]) => {
        if (!cRes.ok) {
          const body = await cRes.json().catch(() => ({}));
          throw new Error(String(body.error ?? `Could not load connections (HTTP ${cRes.status}).`).replaceAll("_", " "));
        }
        const data = await cRes.json();
        if (controller.signal.aborted) return;
        setConnections(data.connections ?? []);
        setActivity(data.activity ?? []);
        setOauth(data.oauth ?? []);
        onChangedRef.current?.(data.connections ?? []);
        if (kRes.ok) {
          const kd = await kRes.json();
          if (!controller.signal.aborted) setApiKeys(kd.apiKeys ?? []);
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Failed to load connections.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!modalEntry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModalEntry(null);
        setEditingConn(null);
        setToken("");
        setCustomHeadersText("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalEntry]);

  function openConnectModal(entry: ConnectorCatalogEntry, existing?: Connection) {
    setError("");
    setNotice("");
    setModalEntry(entry);
    setEditingConn(existing ?? null);
    setName(existing?.name ?? entry.name);
    setDescription(existing?.description ?? "");
    setUrl(existing?.url ?? entry.defaultUrl);
    setAuthType(existing?.authType ?? (entry.authMode === "token" ? "bearer" : entry.id === "custom_rest" ? "none" : "bearer"));
    setAuthHeaderName(existing?.authHeaderName ?? "X-API-Key");
    setToken("");
    setCustomHeadersText("");
    setQueryParamsText(existing?.queryParams ? JSON.stringify(existing.queryParams) : "");
    setSelectedResText(existing?.selectedResources?.join(", ") ?? "");
    setAuthorize(existing?.authorizedForMissions ?? true);
    setPerms(existing?.permissions ?? [...entry.defaultPermissions]);
  }

  function closeModal() {
    setModalEntry(null);
    setEditingConn(null);
    setToken("");
    setCustomHeadersText("");
  }

  async function saveModal(e: FormEvent) {
    e.preventDefault();
    if (!modalEntry) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let customHeaders: Record<string, string> | undefined;
      if (customHeadersText.trim()) {
        const parsed = JSON.parse(customHeadersText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error('Custom headers must be JSON, e.g. {"X-Org":"acme"}.');
        customHeaders = parsed as Record<string, string>;
      }
      let queryParams: Record<string, string> | undefined;
      if (queryParamsText.trim()) {
        const parsed = JSON.parse(queryParamsText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error('Query params must be JSON, e.g. {"limit":"20"}.');
        queryParams = parsed as Record<string, string>;
      }
      const selectedResources = selectedResText
        .split(",")
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 10);

      if (editingConn) {
        const patch: Record<string, unknown> = {
          name,
          description,
          url,
          authType,
          enabled: true,
          authorizedForMissions: authorize,
          permissions: modalEntry.kind === "api" ? ["read"] : perms.length ? perms : ["list_tools"],
          queryParams: queryParams ?? null,
          selectedResources,
          ...(authType === "api_key" && authHeaderName.trim() ? { authHeaderName: authHeaderName.trim() } : {}),
          ...(token.trim() ? { token: token.trim() } : {}),
          ...(customHeaders ? { customHeaders } : {}),
        };
        const res = await fetch(`/api/connections/${editingConn.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(String(data.error ?? "Update failed").replaceAll("_", " "));
        setNotice(`${name} updated.`);
      } else {
        const res = await fetch("/api/connections", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            description,
            kind: modalEntry.kind,
            provider: modalEntry.id,
            url,
            authType,
            ...(authType === "api_key" && authHeaderName.trim() ? { authHeaderName: authHeaderName.trim() } : {}),
            ...(authType !== "none" && token.trim() ? { token: token.trim() } : {}),
            ...(customHeaders ? { customHeaders } : {}),
            ...(queryParams ? { queryParams } : {}),
            ...(selectedResources.length ? { selectedResources } : {}),
            permissions: modalEntry.kind === "api" ? ["read"] : perms.length ? perms : ["list_tools"],
            authorizedForMissions: authorize,
            consent: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error === "invalid_public_https_endpoint"
            ? "Enter a valid public HTTPS URL (no embedded credentials, query string, or private address)."
            : String(data.error ?? "Could not save connection").replaceAll("_", " "));
        }
        setNotice(`${name} saved with encrypted credentials. Click Test to verify live connectivity.`);
      }
      closeModal();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save connection.");
    } finally {
      setBusy(false);
    }
  }

  async function patchConn(id: string, patch: Record<string, unknown>, msg: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/connections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error("Update failed.");
      setNotice(msg);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function testConn(conn: Connection) {
    if (!window.confirm(`Test connection "${conn.name}" (${new URL(conn.url).hostname})? Read-only DNS-pinned HTTPS call; no mission data is sent.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/connections/${conn.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", consent: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Test failed").replaceAll("_", " "));
      setNotice(`Verified ${conn.name}: ${data.status}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection test failed.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function removeConn(conn: Connection) {
    if (!window.confirm(`Delete "${conn.name}" and all encrypted credentials?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/connections/${conn.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not delete connection.");
      setNotice(`Deleted ${conn.name}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateApiKey(e: FormEvent) {
    e.preventDefault();
    if (!keyScopes.length) { setError("Select at least one API key scope."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: keyName, scopes: keyScopes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Could not create API key").replaceAll("_", " "));
      setFreshSecret(data.secret);
      setKeyName("");
      setNotice("API key created. Copy it now — it will never be shown again.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "API key creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeKey(id: string) {
    if (!window.confirm("Revoke this API key immediately?")) return;
    setBusy(true);
    try {
      await fetch(`/api/api-keys/${id}`, { method: "DELETE" });
      setNotice("API key revoked.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  const oauthByProvider = new Map(oauth.map(o => [o.provider, o]));

  return (
    <section className="customer-panel">
      <div className="section-heading">
        <div>
          <h2>{t("Connector Catalog & Integrations", "कनेक्टर कैटलॉग और एकीकरण")}</h2>
          <p className="muted">
            Connect read-only tools via OAuth PKCE, encrypted API tokens, custom REST APIs, or the official MCP SDK. All credentials stay encrypted server-side.
          </p>
        </div>
      </div>

      {oauthBanner && (
        <div className={`oauth-feedback ${oauthBanner.ok ? "oauth-feedback-ok" : "oauth-feedback-err"}`} role={oauthBanner.ok ? "status" : "alert"}>
          <span>{oauthBanner.text}</span>
          <button type="button" className="icon-button" aria-label="Dismiss OAuth notice" onClick={() => setOauthBanner(null)}><X size={14} /></button>
        </div>
      )}
      {error && !modalEntry && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="form-feedback" role="status">{notice}</p>}

      {/* Active / Saved Connections — displayed ABOVE catalog */}
      <h3 style={{ fontSize: 17, marginTop: 12 }}>Your connected applications ({connections.length})</h3>
      {loading ? (
        <p className="muted">Loading connections…</p>
      ) : !connections.length ? (
        <div className="empty-panel" style={{ marginTop: 8 }}>
          <Cable size={20} />
          <p>No connections configured yet. Choose a connector from the catalog below.</p>
        </div>
      ) : (
        <div className="connection-list" style={{ marginTop: 10 }}>
          {connections.map(conn => {
            const entry = CONNECTOR_CATALOG.find(c => c.id === conn.provider) ?? CONNECTOR_CATALOG[2];
            const needsAuth = conn.enabled && conn.status === "connected" && !conn.authorizedForMissions;
            return (
              <article key={conn.id} className="panel-card connection-item" style={needsAuth ? { borderColor: "var(--signal)" } : undefined}>
                <div className="connection-item-head">
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start", minWidth: 0 }}>
                    <span className="connector-icon-box"><ConnectorBrandIcon provider={conn.provider} size={18} /></span>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 15 }}>{conn.name}</strong>
                      <small className="muted" style={{ display: "block" }}>{entry.name} · {conn.kind.toUpperCase()} · {conn.authType} · {conn.url}</small>
                    </div>
                  </div>
                  <span className={`status-pill status-${needsAuth ? "ready" : conn.status}`}>
                    {needsAuth ? "Needs mission auth" : conn.status === "connected" ? "Connected" : conn.status === "error" ? "Error" : "Disconnected"}
                  </span>
                </div>
                <div className="connection-meta">
                  <span>{conn.hasToken ? <><KeyRound size={12} /> Token encrypted</> : "No token"}</span>
                  {conn.hasHeaders && <span>Headers encrypted</span>}
                  {conn.queryParams && <span>{Object.keys(conn.queryParams).length} query param(s)</span>}
                  <span>{conn.authorizedForMissions ? "Mission access: Authorized" : "Mission access: Off (agents cannot read yet)"}</span>
                  <span>Last test: {conn.lastStatus ?? "Not tested"}</span>
                </div>

                {conn.metadata?.availableResources && conn.metadata.availableResources.length > 0 && (
                  <details>
                    <summary>Discovered items ({conn.metadata.availableResources.length}) — select items for missions</summary>
                    <ul className="mcp-tool-list">
                      {conn.metadata.availableResources.map(item => {
                        const checked = conn.selectedResources.includes(item.id);
                        return (
                          <li key={item.id}>
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={checked}
                              onChange={() => {
                                const next = checked ? conn.selectedResources.filter(x => x !== item.id) : [...conn.selectedResources, item.id];
                                void patchConn(conn.id, { selectedResources: next }, `Selected ${next.length} resource(s).`);
                              }}
                            />
                            <div>
                              <strong>{item.label}</strong>
                              <small className="muted" style={{ display: "block" }}>{item.id}{item.detail ? ` · ${item.detail}` : ""}</small>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}

                {conn.metadata?.tools && conn.metadata.tools.length > 0 && (
                  <details>
                    <summary>Discovered MCP tools ({conn.metadata.tools.length}) — explicit authorization required</summary>
                    <ul className="mcp-tool-list">
                      {conn.metadata.tools.map(tool => {
                        const allowed = conn.metadata?.allowedTools ?? [];
                        const isAllowed = allowed.includes(tool.name);
                        return (
                          <li key={tool.name}>
                            <input
                              type="checkbox"
                              disabled={busy || !tool.readOnlyDeclared}
                              checked={isAllowed}
                              onChange={() => {
                                const next = isAllowed ? allowed.filter(n => n !== tool.name) : [...allowed, tool.name];
                                void patchConn(conn.id, { allowedTools: next }, `Updated allowlist (${next.length} tool(s)).`);
                              }}
                            />
                            <div>
                              <code>{tool.name}</code>{" "}
                              <span className="muted">
                                {tool.readOnlyDeclared ? (isAllowed ? "· authorized" : "· not authorized") : "· blocked (non-readonly)"}
                                {tool.hasRequiredArgs ? " · requires args (AJV validated)" : ""}
                              </span>
                              {tool.description && <small className="muted" style={{ display: "block", marginTop: 2 }}>{tool.description}</small>}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}

                {conn.metadata?.previewSample && (
                  <details>
                    <summary>Returned data preview</summary>
                    <pre>{conn.metadata.previewSample}</pre>
                  </details>
                )}

                <div className="button-row" style={{ marginTop: 8 }}>
                  {needsAuth && (
                    <button
                      type="button"
                      className="primary-button"
                      style={{ padding: "6px 12px", fontSize: 12 }}
                      disabled={busy}
                      onClick={() => void patchConn(conn.id, { authorizedForMissions: true }, `${conn.name} is now authorized for Chat & missions.`)}
                    >
                      Authorize for chat & missions
                    </button>
                  )}
                  <button type="button" className="compact-button" disabled={busy || !conn.enabled} onClick={() => void testConn(conn)}>
                    <Play size={13} /> Test
                  </button>
                  <button type="button" className="compact-button" disabled={busy} onClick={() => openConnectModal(entry, conn)}>
                    <RefreshCw size={13} /> {conn.enabled ? "Edit / Reconnect" : "Reconnect"}
                  </button>
                  {!needsAuth && (
                    <button
                      type="button"
                      className="compact-button"
                      disabled={busy}
                      onClick={() => void patchConn(conn.id, { authorizedForMissions: !conn.authorizedForMissions }, conn.authorizedForMissions ? "Mission access revoked." : "Authorized for missions.")}
                    >
                      {conn.authorizedForMissions ? "Revoke mission access" : "Authorize for missions"}
                    </button>
                  )}
                  {conn.enabled && (
                    <button
                      type="button"
                      className="compact-button"
                      disabled={busy}
                      onClick={() => void patchConn(conn.id, { disconnect: true }, "Disconnected and credentials cleared.")}
                    >
                      Disconnect
                    </button>
                  )}
                  <button type="button" className="compact-button danger" disabled={busy} onClick={() => void removeConn(conn)}>
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Connector Catalog Grid */}
      <h3 style={{ fontSize: 16, marginTop: 24 }}>Available connectors</h3>
      <div className="connector-catalog-grid">
        {CONNECTOR_CATALOG.map(entry => {
          const matches = connections.filter(c => c.provider === entry.id);
          const connected = matches.some(c => c.status === "connected" && c.enabled);
          const oauthInfo = oauthByProvider.get(entry.id);
          const isOauthConfigured = entry.authMode === "oauth_pkce" && !!oauthInfo?.configured;
          const isOauthMissing = entry.authMode === "oauth_pkce" && !isOauthConfigured;
          const isNotionOauthReady = entry.id === "notion" && !!oauthInfo?.oauthConfigured;
          const isGithubOauthReady = entry.id === "github" && !!oauthInfo?.oauthConfigured;
          const pillClass = connected ? "connected" : isOauthMissing ? "setup_required" : (isOauthConfigured || isNotionOauthReady || isGithubOauthReady) ? "ready" : matches.length ? "disconnected" : "disconnected";
          const pillLabel = connected ? "Connected" : isOauthMissing ? "Setup required" : (isOauthConfigured || isNotionOauthReady || isGithubOauthReady) ? "Ready" : matches.length ? `${matches.length} saved` : "Available";

          return (
            <article key={entry.id} className="connector-card">
              <div className="connector-card-head">
                <div className="connector-card-title">
                  <span className="connector-icon-box"><ConnectorBrandIcon provider={entry.id} size={18} /></span>
                  <div>
                    <strong>{entry.name}</strong>
                    <small className="muted" style={{ display: "block", fontSize: 11 }}>{entry.category}{entry.priority === 1 ? " · Core" : ""}</small>
                  </div>
                </div>
                <span className={`status-pill status-${pillClass}`}>{pillLabel}</span>
              </div>
              <p>{entry.tagline}</p>
              <div className="connector-card-actions">
                {isOauthConfigured && !connected ? (
                  <>
                    <a className="primary-button" style={{ padding: "7px 12px", fontSize: 12 }} href={`/api/integrations/google?provider=${entry.id}`}>
                      Connect
                    </a>
                    <button type="button" className="secondary-button" style={{ padding: "7px 10px", fontSize: 12 }} onClick={() => openConnectModal(entry)}>
                      Details
                    </button>
                  </>
                ) : isNotionOauthReady && !connected ? (
                  <>
                    <a className="primary-button" style={{ padding: "7px 12px", fontSize: 12 }} href="/api/integrations/notion">
                      Connect Notion
                    </a>
                    <button type="button" className="secondary-button" style={{ padding: "7px 10px", fontSize: 12 }} onClick={() => openConnectModal(entry)}>
                      Manual token
                    </button>
                  </>
                ) : isGithubOauthReady && !connected ? (
                  <>
                    <a className="primary-button" style={{ padding: "7px 12px", fontSize: 12 }} href="/api/integrations/github">
                      Connect GitHub
                    </a>
                    <button type="button" className="secondary-button" style={{ padding: "7px 10px", fontSize: 12 }} onClick={() => openConnectModal(entry)}>
                      Manual PAT
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={connected ? "secondary-button" : "primary-button"}
                    style={{ padding: "7px 12px", fontSize: 12 }}
                    onClick={() => openConnectModal(entry)}
                  >
                    <Plus size={13} /> {entry.authMode === "oauth_pkce" ? (connected ? "Reconnect" : "Configure") : matches.length ? "Add another" : "Connect"}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Inbound Meshmind API Keys */}
      <div className="panel-card" style={{ marginTop: 24 }}>
        <div className="connection-item-head">
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}><KeyRound size={15} style={{ display: "inline", marginRight: 6 }} />Inbound Meshmind API Keys</h3>
            <p className="muted" style={{ fontSize: 12, marginTop: 3 }}>
              Generate scoped, revocable keys to call <code>/api/agents</code>, <code>/api/runs</code>, and <code>/api/missions</code> programmatically. SHA-256 hashed at rest.
            </p>
          </div>
        </div>

        {freshSecret && (
          <div className="api-secret-box" style={{ marginTop: 10 }}>
            <strong>Copy your API key now — it will never be shown again:</strong>
            <code>{freshSecret}</code>
            <div className="button-row">
              <button type="button" className="compact-button" onClick={() => { void navigator.clipboard?.writeText(freshSecret); setNotice("API key copied."); }}>
                <Copy size={13} /> Copy
              </button>
              <button type="button" className="compact-button" onClick={() => setFreshSecret(null)}>Dismiss</button>
            </div>
          </div>
        )}

        <form className="inline-form" style={{ marginTop: 12 }} onSubmit={handleCreateApiKey}>
          <input required minLength={2} maxLength={80} value={keyName} onChange={e => setKeyName(e.target.value)} placeholder="Key label (e.g. CI Automation)" aria-label="API key name" />
          <div className="chip-checks">
            {(["agents:read", "missions:read", "missions:run"] as const).map(scope => (
              <label key={scope} className="inline-check">
                <input type="checkbox" checked={keyScopes.includes(scope)} onChange={() => setKeyScopes(p => p.includes(scope) ? p.filter(x => x !== scope) : [...p, scope])} />
                <span><code>{scope}</code></span>
              </label>
            ))}
          </div>
          <button type="submit" className="primary-button" disabled={busy}>Generate key</button>
        </form>

        {apiKeys.length > 0 && (
          <div style={{ marginTop: 12 }}>
            {apiKeys.map(k => (
              <div key={k.id} className="apikey-row">
                <div>
                  <strong>{k.name}</strong> <code className="muted">{k.keyPrefix}…</code>
                  <small className="muted" style={{ display: "block" }}>
                    Scopes: {k.scopes.join(", ")} · {k.revokedAt ? "Revoked" : k.lastUsedAt ? `Last used ${new Date(k.lastUsedAt).toLocaleString()}` : "Never used"}
                  </small>
                </div>
                {!k.revokedAt && (
                  <button type="button" className="compact-button danger" disabled={busy} onClick={() => void revokeKey(k.id)}>Revoke</button>
                )}
              </div>
            ))}
          </div>
        )}

        <details style={{ marginTop: 10 }}>
          <summary>Usage example (curl)</summary>
          <pre>{`curl -H "Authorization: Bearer mmk_YOUR_KEY" http://localhost:3000/api/agents`}</pre>
        </details>
      </div>

      {/* Modal for Connect / Reconnect / Setup */}
      {modalEntry && (
        <div className="mm-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="conn-modal-title" onClick={e => { if (e.target === e.currentTarget) closeModal(); }}>
          <div className="mm-modal">
            <div className="mm-modal-head">
              <div>
                <h3 id="conn-modal-title">{editingConn ? `Edit / Reconnect ${editingConn.name}` : `Connect ${modalEntry.name}`}</h3>
                <p>{modalEntry.tagline}</p>
              </div>
              <button type="button" className="icon-button" aria-label="Close modal" onClick={closeModal}><X size={16} /></button>
            </div>

            {error && <p className="workspace-error" role="alert" style={{ marginTop: 0, marginBottom: 12 }}>{error}</p>}

            {modalEntry.authMode === "oauth_pkce" ? (
              <div className="stack-gap">
                {(() => {
                  const info = oauthByProvider.get(modalEntry.id);
                  const isConfigured = !!info?.configured;
                  return (
                    <>
                      <div className="panel-card">
                        <div className="connection-item-head" style={{ marginBottom: 8 }}>
                          <strong>OAuth 2.0 PKCE (Read-only)</strong>
                          <span className={`status-pill status-${isConfigured ? "ready" : "setup_required"}`}>
                            {isConfigured ? "Ready to connect" : "Setup required"}
                          </span>
                        </div>
                        <p className="muted" style={{ fontSize: 12 }}>{info?.setupNote}</p>
                        <small className="muted" style={{ display: "block", marginTop: 6 }}>Scope: <code>{modalEntry.allowedScopes.join(", ")}</code></small>
                      </div>
                      <details className="panel-card">
                        <summary>Developer setup instructions</summary>
                        <ol style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12, color: "var(--muted)", display: "grid", gap: 5 }}>
                          {modalEntry.setupSteps.map((s, i) => <li key={i}>{s}</li>)}
                        </ol>
                      </details>
                      <div className="button-row" style={{ justifyContent: "space-between" }}>
                        {isConfigured ? (
                          <a className="primary-button" href={`/api/integrations/google?provider=${modalEntry.id}`}>
                            Connect {modalEntry.name}
                          </a>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>Configure environment credentials first to enable Connect.</span>
                        )}
                        <button type="button" className="secondary-button" onClick={closeModal}>Close</button>
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              <form className="connector-form" onSubmit={saveModal}>
                {modalEntry.id === "notion" && oauthByProvider.get("notion")?.oauthConfigured && (
                  <div className="panel-card" style={{ marginBottom: 6 }}>
                    <div className="connection-item-head" style={{ marginBottom: 6 }}>
                      <strong>One-click Notion OAuth</strong>
                      <span className="status-pill status-ready">Ready</span>
                    </div>
                    <p className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                      Authorize via Notion&apos;s public OAuth flow. Meshmind keeps operations read-only and stores the access token encrypted with AES-256-GCM.
                    </p>
                    <a className="primary-button" style={{ fontSize: 13, padding: "8px 14px" }} href="/api/integrations/notion">
                      Connect with Notion OAuth
                    </a>
                  </div>
                )}
                <details style={{ marginBottom: 4 }}>
                  <summary>Setup instructions for {modalEntry.name}</summary>
                  <ol style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 12, color: "var(--muted)", display: "grid", gap: 4 }}>
                    {modalEntry.setupSteps.map((s, i) => <li key={i}>{s}</li>)}
                  </ol>
                </details>

                <label htmlFor="m-name">Connection name</label>
                <input id="m-name" required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} />

                <label htmlFor="m-url">Public HTTPS endpoint</label>
                <input id="m-url" type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder={modalEntry.defaultUrl || (modalEntry.kind === "mcp" ? "https://mcp.example.com/mcp" : "https://api.example.com/data")} readOnly={modalEntry.authMode === "token"} />

                {modalEntry.authMode === "configurable" && (
                  <>
                    <label htmlFor="m-auth-type">Authentication type</label>
                    <select id="m-auth-type" value={authType} onChange={e => setAuthType(e.target.value as Connection["authType"])}>
                      <option value="none">No authentication</option>
                      <option value="bearer">Bearer / OAuth access token</option>
                      <option value="api_key">API key header</option>
                      <option value="basic">Basic auth (user:pass)</option>
                      <option value="custom_headers">Custom headers only</option>
                    </select>
                  </>
                )}

                {authType === "api_key" && (
                  <>
                    <label htmlFor="m-hdr">API key header name</label>
                    <input id="m-hdr" value={authHeaderName} onChange={e => setAuthHeaderName(e.target.value)} maxLength={64} />
                  </>
                )}

                {authType !== "none" && authType !== "custom_headers" && (
                  <>
                    <label htmlFor="m-token">{modalEntry.tokenLabel ?? "Credential"} {editingConn ? "(leave blank to keep current)" : "(encrypted server-side)"}</label>
                    <input id="m-token" type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} placeholder={modalEntry.tokenPlaceholder ?? "Never returned to browser or LLM"} required={!editingConn && modalEntry.authMode === "token"} />
                  </>
                )}

                {modalEntry.id === "custom_rest" && (
                  <>
                    <label htmlFor="m-qp">Query parameters (optional JSON)</label>
                    <input id="m-qp" value={queryParamsText} onChange={e => setQueryParamsText(e.target.value)} placeholder='{"limit":"20","status":"active"}' />
                  </>
                )}

                {modalEntry.authMode === "configurable" && (
                  <>
                    <label htmlFor="m-chdr">Custom headers (optional JSON, encrypted)</label>
                    <textarea id="m-chdr" rows={2} value={customHeadersText} onChange={e => setCustomHeadersText(e.target.value)} placeholder='{"X-Workspace":"research"}' />
                  </>
                )}

                {modalEntry.authMode === "token" && (
                  <>
                    <label htmlFor="m-res">Optional target resources (comma-separated)</label>
                    <input id="m-res" value={selectedResText} onChange={e => setSelectedResText(e.target.value)} placeholder={modalEntry.resourceHint} />
                  </>
                )}

                {modalEntry.kind === "mcp" && (
                  <fieldset className="perm-fieldset">
                    <legend>Allowed MCP operations</legend>
                    {[
                      ["list_tools", "Discover tools"],
                      ["read_resources", "Read resources"],
                      ["call_readonly_tools", "Call explicitly allowlisted read-only tools"],
                    ].map(([k, label]) => (
                      <label key={k} className="inline-check">
                        <input type="checkbox" checked={perms.includes(k)} onChange={() => setPerms(p => p.includes(k) ? p.filter(x => x !== k) : [...p, k])} />
                        <span>{label}</span>
                      </label>
                    ))}
                  </fieldset>
                )}

                <label className="inline-check">
                  <input type="checkbox" checked={authorize} onChange={e => setAuthorize(e.target.checked)} />
                  <span>Authorize this source for explicit selection in missions</span>
                </label>

                <p className="muted source-note" style={{ fontSize: 11 }}>
                  <Lock size={12} aria-hidden="true" /> Public HTTPS · IPv4 DNS pinned · no redirects · read-only only · permissions verified on every tool call.
                </p>

                <div className="button-row" style={{ justifyContent: "flex-end", marginTop: 4 }}>
                  <button type="button" className="secondary-button" onClick={closeModal}>Cancel</button>
                  <button type="submit" className="primary-button" disabled={busy}>
                    {busy ? "Saving…" : editingConn ? "Save changes" : "Save connection"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Activity Log */}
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
