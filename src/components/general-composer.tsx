"use client";

import { useState, type ChangeEvent } from "react";
import { ArrowUpRight, Bookmark, Cable, FileUp, Globe, ShieldCheck, SlidersHorizontal, Sparkles, X } from "lucide-react";
import type { MissionDocument } from "@/domain/document-parser";
import { detectRequestedProviders, missionLabels, type ExecutionMode, type MissionType } from "@/domain/mission-engine";
import { usePreferences } from "./preferences";
import { VoiceWidget } from "./voice-widget";
import type { NetworkAgent } from "./agent-network-panel";

type ConnectionSummary = {
  id: string;
  name: string;
  kind: "api" | "mcp";
  provider?: string;
  enabled: boolean;
  authorizedForMissions: boolean;
};

export type LaunchGeneralPayload = {
  objective: string;
  missionType?: MissionType;
  documents: MissionDocument[];
  connectionIds: string[];
  networkAgentIds: string[];
  executionMode: ExecutionMode;
  mode: "fixture" | "live";
  threshold?: number;
  approvalRequired: boolean;
  externalConsent?: true;
};

export function GeneralComposer({
  connections,
  networkAgents,
  initialNetworkAgentIds = [],
  live,
  voiceEnabled,
  disabled,
  prefill,
  onLaunch,
  onSaveTemplate,
  onOpenConnections,
}: {
  connections: ConnectionSummary[];
  networkAgents: NetworkAgent[];
  initialNetworkAgentIds?: string[];
  live: { enabled: boolean; model: string | null };
  voiceEnabled: boolean;
  disabled: boolean;
  prefill?: { objective: string; missionType?: MissionType; executionMode?: ExecutionMode; threshold?: number } | null;
  onLaunch: (payload: LaunchGeneralPayload) => void;
  onSaveTemplate?: (payload: { title: string; missionType: MissionType; objective: string; executionMode: ExecutionMode; threshold: number }) => void;
  onOpenConnections: () => void;
}) {
  const { t } = usePreferences();
  const [objective, setObjective] = useState(prefill?.objective ?? "");
  const [missionType, setMissionType] = useState<MissionType | "auto">(prefill?.missionType ?? "auto");
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(prefill?.executionMode ?? "balanced");
  const [runMode, setRunMode] = useState<"auto" | "fixture" | "live">("auto");
  const [threshold, setThreshold] = useState(prefill?.threshold ?? 75);
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [selectedConns, setSelectedConns] = useState<string[]>([]);
  const [selectedNetwork, setSelectedNetwork] = useState<string[]>(initialNetworkAgentIds);
  const [documents, setDocuments] = useState<MissionDocument[]>([]);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [voiceMode, setVoiceMode] = useState<"translate" | "transcribe">("translate");

  const showAttendanceThreshold = missionType === "attendance" || /\battendance|उपस्थिति/i.test(objective);
  const authorizedConnections = connections.filter(c => c.enabled && c.authorizedForMissions);
  const namedProviders = detectRequestedProviders(objective);
  const matchedAutoConn = selectedConns.length === 0 && namedProviders.length > 0
    ? authorizedConnections.filter(c => c.provider && namedProviders.includes(c.provider as typeof namedProviders[number]))
    : [];
  const missingProvider = selectedConns.length === 0 && namedProviders.length > 0 && matchedAutoConn.length === 0
    ? namedProviders[0]
    : null;

  const usingExternalSource = selectedConns.length > 0 || matchedAutoConn.length > 0;
  const activeRunMode: "auto" | "fixture" | "live" = runMode === "live" && !live.enabled ? "auto" : runMode;
  const effectiveMode: "fixture" | "live" = activeRunMode === "auto"
    ? (usingExternalSource && live.enabled ? "live" : "fixture")
    : activeRunMode;

  const executionStatusLabel = (() => {
    if (missingProvider) return `Needs ${missingProvider.replaceAll("_", " ")} connected in Integrations`;
    if (usingExternalSource && effectiveMode === "live") {
      const count = selectedConns.length || matchedAutoConn.length;
      return `Live Groq + ${count} authorized source(s)`;
    }
    if (usingExternalSource && effectiveMode !== "live") return "Connected source requires Live Groq tools";
    if (effectiveMode === "live" && documents.length > 0) return `Live Groq (${live.model}) on attached file(s)`;
    if (effectiveMode === "live") return `Live Groq (${live.model}) — attachment-free collaboration`;
    if (documents.length > 0) return "Deterministic verified on attached file(s)";
    return "Attachment-free — 3-agent collaborative plan & verification";
  })();

  function clearFeedback() {
    if (error) setError("");
    if (message) setMessage("");
  }

  async function handleFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    if (documents.length + files.length > 5) {
      setError("Attach up to 5 files per mission.");
      return;
    }
    setUploading(true);
    setError("");
    setMessage("");
    try {
      const parsedDocs: MissionDocument[] = [];
      for (const file of files) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/missions/parse", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message ?? String(data.error ?? "Upload failed").replaceAll("_", " "));
        parsedDocs.push(data.document);
      }
      setDocuments(prev => [...prev, ...parsedDocs].slice(0, 5));
      setError("");
      setMessage(`Attached ${parsedDocs.length} validated file(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not parse uploaded file.");
    } finally {
      setUploading(false);
    }
  }

  function submit() {
    setError("");
    if (objective.trim().length < 5) {
      setError("Describe what you would like your agents to accomplish.");
      return;
    }
    if (missingProvider) {
      setError(`Connect and authorize ${missingProvider.replaceAll("_", " ")} inside Integrations before running this objective.`);
      return;
    }
    if (usingExternalSource && effectiveMode !== "live") {
      setError(
        live.enabled
          ? "Selected or auto-discovered connections require Live Groq tools mode. Open Advanced options to switch to Live Groq tools."
          : "Connected source missions require Live Groq tools. Add a Groq API key in Settings first.",
      );
      return;
    }
    const useLive = effectiveMode === "live";
    if (useLive && !window.confirm("Send the objective and sanitized input summaries to Groq for tool-calling execution? No saved credentials or tokens are ever shared with the model.")) {
      return;
    }
    const finalConns = selectedConns.length > 0 ? selectedConns : matchedAutoConn.map(c => c.id);
    onLaunch({
      objective: objective.trim(),
      ...(missionType !== "auto" ? { missionType } : {}),
      documents,
      connectionIds: finalConns,
      networkAgentIds: selectedNetwork,
      executionMode,
      mode: useLive ? "live" : "fixture",
      ...(showAttendanceThreshold ? { threshold } : {}),
      approvalRequired,
      ...(useLive ? { externalConsent: true as const } : {}),
    });
  }

  return (
    <section className="mission-composer general-composer" aria-label="Mission composer">
      <div className="section-heading" style={{ marginBottom: 10 }}>
        <div>
          <h2 style={{ fontSize: 22 }}>{t("What should your agent team accomplish?", "आपकी एजेंट टीम को क्या पूरा करना है?")}</h2>
          <p className="muted">
            {t(
              "No attachment is required for general objectives. Add files or connect authorized tools only when your task needs external data.",
              "सामान्य उद्देश्यों के लिए फ़ाइल आवश्यक नहीं है। बाहरी डेटा के लिए ही फ़ाइल या अधिकृत स्रोत जोड़ें।",
            )}
          </p>
        </div>
      </div>

      <div className="command-input">
        <textarea
          aria-label="Mission objective"
          maxLength={1500}
          rows={2}
          disabled={disabled}
          value={objective}
          onChange={e => { setObjective(e.target.value); clearFeedback(); }}
          placeholder={t(
            "e.g. Plan a 3-step API rollout checklist, analyze my connected Notion books page, or compare two attached specs…",
            "जैसे: API रोलआउट की 3-चरणीय योजना बनाएँ, मेरे Notion books पेज का विश्लेषण करें, या दो दस्तावेज़ों की तुलना करें…",
          )}
        />
        <div className="composer-input-tools">
          <VoiceWidget
            voiceEnabled={voiceEnabled || live.enabled}
            mode={voiceMode}
            disabled={disabled}
            continuousAvailable
            onTranscript={text => { setObjective(prev => (prev ? `${prev} ${text}` : text).slice(0, 1500)); setError(""); }}
            onError={msg => { setError(msg); if (msg) setMessage(""); }}
            onStatus={msg => { setMessage(msg); if (msg && !msg.toLowerCase().includes("cancel")) setError(""); }}
          />
        </div>
      </div>

      {documents.length > 0 && (
        <div className="attached-files">
          {documents.map(doc => (
            <span key={doc.id} className="file-chip">
              <strong>{doc.name}</strong>
              <small>{doc.kind.toUpperCase()}{doc.rowCount !== undefined ? ` · ${doc.rowCount} rows` : ""}</small>
              <button type="button" aria-label={`Remove ${doc.name}`} onClick={() => { setDocuments(prev => prev.filter(d => d.id !== doc.id)); clearFeedback(); }}>
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}

      {matchedAutoConn.length > 0 && (
        <p className="form-feedback" role="status" style={{ marginTop: 8 }}>
          Will auto-discover authorized source: <strong>{matchedAutoConn.map(c => c.name).join(", ")}</strong>.
        </p>
      )}

      {authorizedConnections.length > 0 && (
        <div className="conn-selector-row">
          <span className="muted">Sources:</span>
          {authorizedConnections.map(conn => (
            <label key={conn.id} className="inline-check">
              <input
                type="checkbox"
                checked={selectedConns.includes(conn.id)}
                onChange={() => { setSelectedConns(prev => prev.includes(conn.id) ? prev.filter(x => x !== conn.id) : [...prev, conn.id]); clearFeedback(); }}
              />
              <span>{conn.name} ({conn.kind.toUpperCase()})</span>
            </label>
          ))}
        </div>
      )}

      {networkAgents.length > 0 && (
        <div className="conn-selector-row">
          <span className="muted"><Globe size={12} style={{ verticalAlign: "-2px" }} /> Network partners:</span>
          {networkAgents.slice(0, 6).map(agent => (
            <label key={agent.id} className="inline-check">
              <input
                type="checkbox"
                checked={selectedNetwork.includes(agent.id)}
                onChange={() => {
                  setSelectedNetwork(prev =>
                    prev.includes(agent.id) ? prev.filter(x => x !== agent.id) : [...prev, agent.id].slice(0, 2),
                  );
                  clearFeedback();
                }}
              />
              <span>{agent.name} ({agent.reputation}/100)</span>
            </label>
          ))}
        </div>
      )}

      <div className="composer-primary-bar">
        <div className="composer-primary-left">
          <label className="compact-button file-import">
            <FileUp size={14} /> {uploading ? "Parsing…" : "Attach file"}
            <input type="file" multiple accept=".csv,.json,.txt,.md,.pdf" disabled={disabled || uploading} onChange={e => void handleFiles(e)} />
          </label>
          <button type="button" className="compact-button" onClick={onOpenConnections}>
            <Cable size={14} /> {authorizedConnections.length ? `${authorizedConnections.length} connector(s)` : "Connect sources"}
          </button>
          <span className="muted" style={{ fontSize: 11 }}>
            {executionStatusLabel}
          </span>
        </div>

        <div className="composer-cta-group">
          {onSaveTemplate && objective.trim().length >= 5 && (
            <button
              type="button"
              className="secondary-button"
              style={{ padding: "9px 12px", fontSize: 13 }}
              disabled={disabled}
              onClick={() => onSaveTemplate({
                title: objective.trim().slice(0, 60),
                missionType: missionType === "auto" ? "custom" : missionType,
                objective: objective.trim(),
                executionMode,
                threshold,
              })}
            >
              <Bookmark size={14} /> Save
            </button>
          )}
          <button type="button" className="primary-button" disabled={disabled || uploading} onClick={submit}>
            <Sparkles size={15} /> {t("Assign mission", "मिशन सौंपें")} <ArrowUpRight size={15} />
          </button>
        </div>
      </div>

      <details className="advanced-drawer">
        <summary><SlidersHorizontal size={13} /> Advanced execution & approval options</summary>
        <div className="composer-settings" style={{ marginTop: 10, marginBottom: 6 }}>
          <div>
            <label htmlFor="mc-type">Workflow</label>
            <select id="mc-type" value={missionType} disabled={disabled} onChange={e => { setMissionType(e.target.value as MissionType | "auto"); clearFeedback(); }}>
              <option value="auto">Auto-detect (recommended)</option>
              {Object.entries(missionLabels).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mc-mode">Execution mode</label>
            <select id="mc-mode" value={activeRunMode} disabled={disabled} onChange={e => { setRunMode(e.target.value as "auto" | "fixture" | "live"); clearFeedback(); }}>
              <option value="auto">Auto (recommended)</option>
              <option value="fixture">Deterministic tools only</option>
              <option value="live" disabled={!live.enabled}>
                Live Groq tools {live.enabled ? `(${live.model})` : "(add key in Settings)"}
              </option>
            </select>
          </div>
          <div>
            <label htmlFor="mc-exec">Depth</label>
            <select id="mc-exec" value={executionMode} disabled={disabled} onChange={e => setExecutionMode(e.target.value as ExecutionMode)}>
              <option value="fast">Fast · core checks</option>
              <option value="balanced">Balanced · standard</option>
              <option value="thorough">Thorough · extended</option>
            </select>
          </div>
          <div>
            <label htmlFor="mc-voice">Voice language mode</label>
            <select id="mc-voice" value={voiceMode} onChange={e => setVoiceMode(e.target.value === "transcribe" ? "transcribe" : "translate")}>
              <option value="translate">Auto-detect → English</option>
              <option value="transcribe">Keep original language</option>
            </select>
          </div>
          {showAttendanceThreshold && (
            <div>
              <label htmlFor="mc-threshold">Threshold</label>
              <div className="threshold-field">
                <input id="mc-threshold" type="number" min={1} max={100} value={threshold} onChange={e => setThreshold(Math.max(1, Math.min(100, Number(e.target.value) || 75)))} />
                <span>%</span>
              </div>
            </div>
          )}
        </div>
        <label className="inline-check" style={{ marginTop: 6 }}>
          <input type="checkbox" checked={approvalRequired} onChange={e => setApprovalRequired(e.target.checked)} />
          <span><ShieldCheck size={13} /> Require my explicit approval before agents execute</span>
        </label>
      </details>

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {message && <p className="form-feedback" role="status">{message}</p>}
    </section>
  );
}
