"use client";

import { useState, type ChangeEvent } from "react";
import { ArrowUpRight, Bookmark, Cable, FileUp, ShieldCheck, SlidersHorizontal, Sparkles, X } from "lucide-react";
import type { MissionDocument } from "@/domain/document-parser";
import { MISSION_TEMPLATES, type MissionTemplate } from "@/domain/mission-templates";
import { missionLabels, type ExecutionMode, type MissionType } from "@/domain/mission-engine";
import { usePreferences } from "./preferences";
import { VoiceWidget } from "./voice-widget";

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
  executionMode: ExecutionMode;
  mode: "fixture" | "live";
  threshold?: number;
  approvalRequired: boolean;
  externalConsent?: true;
};

export function GeneralComposer({
  connections,
  live,
  voiceEnabled,
  disabled,
  prefill,
  onLaunch,
  onSaveTemplate,
  onOpenConnections,
}: {
  connections: ConnectionSummary[];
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
  const [documents, setDocuments] = useState<MissionDocument[]>([]);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [voiceMode, setVoiceMode] = useState<"translate" | "transcribe">("translate");

  const showAttendanceThreshold = missionType === "attendance" || /\battendance|उपस्थिति/i.test(objective);
  const authorizedConnections = connections.filter(c => c.enabled && c.authorizedForMissions);
  // Keep execution mode honest: never leave stale "live" selected when provider is unavailable.
  const activeRunMode: "auto" | "fixture" | "live" = runMode === "live" && !live.enabled ? "auto" : runMode;
  const effectiveMode: "fixture" | "live" = activeRunMode === "auto"
    ? (selectedConns.length > 0 && live.enabled ? "live" : "fixture")
    : activeRunMode;
  const hasAnySource = documents.length > 0 || selectedConns.length > 0;
  const looksLikeResearch = missionType === "research" || /\b(?:research|search the web|look up online|latest news|browse web)\b/i.test(objective);

  const executionStatusLabel = (() => {
    if (selectedConns.length > 0 && effectiveMode === "live") return `Live Groq + ${selectedConns.length} authorized source(s)`;
    if (selectedConns.length > 0 && effectiveMode !== "live") return "Source selected — enable Live Groq tools";
    if (effectiveMode === "live" && documents.length > 0) return `Live Groq (${live.model}) on attached file(s)`;
    if (effectiveMode === "live") return `Live Groq (${live.model}) — no web search tool`;
    if (documents.length > 0) return "Deterministic verified on attached file(s)";
    return "No source attached (no live web search)";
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

  async function applyTemplate(tpl: MissionTemplate) {
    setError("");
    setMessage(`Loading template "${tpl.title}" (synthetic example data)…`);
    setObjective(tpl.objective);
    setMissionType(tpl.missionType);
    setExecutionMode(tpl.executionMode);
    if (tpl.threshold) setThreshold(tpl.threshold);

    const loaded: MissionDocument[] = [];
    for (const sf of tpl.sampleFiles) {
      const mime = sf.kind === "csv" ? "text/csv" : sf.kind === "json" ? "application/json" : sf.kind === "md" ? "text/markdown" : "text/plain";
      const file = new File([sf.content], sf.name, { type: mime });
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/missions/parse", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok && data.document) loaded.push(data.document);
    }
    setDocuments(loaded);
    setMessage(`Template loaded: ${tpl.title}. Click Assign mission when ready.`);
  }

  function submit() {
    setError("");
    if (objective.trim().length < 5) {
      setError("Describe what you would like your agents to accomplish.");
      return;
    }
    if (!hasAnySource && looksLikeResearch) {
      setError("Live web search is not available in Meshmind. Attach a document/dataset or select an authorized connected source (GitHub, Notion, Slack, Drive, Gmail, REST, or MCP) for grounded research.");
      return;
    }
    if (selectedConns.length > 0 && effectiveMode !== "live") {
      setError(
        live.enabled
          ? "Selected external connections require Live Groq tools mode. Open Advanced options to switch to Live Groq tools, or uncheck the connection."
          : "Selected external connections require Live Groq tools. Add a Groq API key in Settings, or upload a file snapshot instead.",
      );
      return;
    }
    const useLive = effectiveMode === "live";
    if (useLive && !window.confirm("Send the objective and sanitized input summaries to Groq for tool-calling execution? No saved credentials or tokens are ever shared with the model.")) {
      return;
    }
    onLaunch({
      objective: objective.trim(),
      ...(missionType !== "auto" ? { missionType } : {}),
      documents,
      connectionIds: selectedConns,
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
          <h2 style={{ fontSize: 22 }}>{t("What would you like your agents to accomplish?", "आप अपने एजेंटों से क्या पूरा करवाना चाहते हैं?")}</h2>
          <p className="muted">
            {t(
              "Describe an objective in plain language, attach files, or connect authorized tools. Meshmind automatically plans, discovers agents, and verifies results.",
              "सामान्य भाषा में उद्देश्य लिखें, फ़ाइल जोड़ें या कनेक्टर चुनें। Meshmind स्वतः एजेंट चुनकर परिणाम सत्यापित करेगा।",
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
            "e.g. Compare these two proposals across pricing and SLA, audit this CSV, or summarize my connected GitHub repo…",
            "जैसे: इन दोनों प्रस्तावों की कीमत और SLA की तुलना करें, या इस CSV की गुणवत्ता जाँचें…",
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

      <div className="template-strip">
        <span className="muted">Starter templates (explicit synthetic examples):</span>
        <div className="template-chips">
          {MISSION_TEMPLATES.map(tpl => (
            <button key={tpl.id} type="button" disabled={disabled || uploading} className="template-chip" onClick={() => void applyTemplate(tpl)}>
              <strong>{tpl.title}</strong>
              <small>{tpl.category}</small>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
