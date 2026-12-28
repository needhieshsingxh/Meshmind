"use client";

import { useState, type ChangeEvent } from "react";
import { ArrowUpRight, Bookmark, Cable, FileUp, ShieldCheck, Sparkles, X } from "lucide-react";
import type { MissionDocument } from "@/domain/document-parser";
import { MISSION_TEMPLATES, type MissionTemplate } from "@/domain/mission-templates";
import { missionLabels, type ExecutionMode, type MissionType } from "@/domain/mission-engine";
import { usePreferences } from "./preferences";
import { VoiceWidget } from "./voice-widget";

type ConnectionSummary = {
  id: string;
  name: string;
  kind: "api" | "mcp";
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
  const [runMode, setRunMode] = useState<"fixture" | "live">("fixture");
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

    // Parse template files via server parser so the exact same validation runs.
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
    setMessage(`Template loaded: ${tpl.title}. Review and click Assign mission when ready.`);
  }

  function submit() {
    setError("");
    if (objective.trim().length < 5) {
      setError("Describe what you would like your agents to accomplish.");
      return;
    }
    if (selectedConns.length > 0 && runMode !== "live") {
      setError(
        live.enabled
          ? "Selected external connections require Live Groq tools mode. Switch Execution to Live Groq tools, or uncheck the connections and upload a file snapshot."
          : "Deterministic mode cannot read selected external connections. Add a Groq API key in Settings to use Live Groq tools, or import the data as a file snapshot.",
      );
      return;
    }
    const useLive = runMode === "live";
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
      <div className="section-heading">
        <div>
          <h2>{t("What would you like your agents to accomplish?", "आप अपने एजेंटों से क्या पूरा करवाना चाहते हैं?")}</h2>
          <p className="muted">
            {t(
              "Attach CSV, JSON, TXT, Markdown, or PDF files, select authorized connections, or dictate via voice.",
              "CSV, JSON, TXT, Markdown या PDF फ़ाइल जोड़ें, कनेक्शन चुनें या आवाज़ से निर्देश दें।",
            )}
          </p>
        </div>
      </div>

      <div className="command-input">
        <textarea
          aria-label="Mission objective"
          maxLength={1500}
          rows={3}
          disabled={disabled}
          value={objective}
          onChange={e => setObjective(e.target.value)}
          placeholder={t(
            "e.g. Compare these two proposals across pricing and SLA, or audit this CSV for anomalies…",
            "जैसे: इन दोनों प्रस्तावों की कीमत और SLA की तुलना करें, या इस CSV की गुणवत्ता जाँचें…",
          )}
        />
        <div className="composer-input-tools">
          <VoiceWidget
            voiceEnabled={voiceEnabled || live.enabled}
            mode={voiceMode}
            disabled={disabled}
            continuousAvailable
            onTranscript={text => setObjective(prev => (prev ? `${prev} ${text}` : text).slice(0, 1500))}
            onError={msg => setError(msg)}
            onStatus={msg => setMessage(msg)}
          />
        </div>
      </div>

      {documents.length > 0 && (
        <div className="attached-files">
          {documents.map(doc => (
            <span key={doc.id} className="file-chip">
              <strong>{doc.name}</strong>
              <small>{doc.kind.toUpperCase()}{doc.rowCount !== undefined ? ` · ${doc.rowCount} rows` : ""}</small>
              <button type="button" aria-label={`Remove ${doc.name}`} onClick={() => setDocuments(prev => prev.filter(d => d.id !== doc.id))}>
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="composer-attach-row">
        <label className="compact-button file-import">
          <FileUp size={15} /> {uploading ? "Parsing…" : "Attach file"}
          <input type="file" multiple accept=".csv,.json,.txt,.md,.pdf" disabled={disabled || uploading} onChange={e => void handleFiles(e)} />
        </label>
        <button type="button" className="compact-button" onClick={onOpenConnections}>
          <Cable size={15} /> {authorizedConnections.length ? `${authorizedConnections.length} authorized source(s)` : "Connect sources"}
        </button>
        <select aria-label="Voice mode" value={voiceMode} onChange={e => setVoiceMode(e.target.value === "transcribe" ? "transcribe" : "translate")} className="mini-select">
          <option value="translate">Voice → English (auto-detect)</option>
          <option value="transcribe">Voice → Original language</option>
        </select>
        <label className="inline-check compact-check">
          <input type="checkbox" checked={approvalRequired} onChange={e => setApprovalRequired(e.target.checked)} />
          <span><ShieldCheck size={13} /> Require my approval before execution</span>
        </label>
      </div>

      {authorizedConnections.length > 0 && (
        <div className="conn-selector-row">
          <span className="muted">Include connected sources:</span>
          {authorizedConnections.map(conn => (
            <label key={conn.id} className="inline-check">
              <input
                type="checkbox"
                checked={selectedConns.includes(conn.id)}
                onChange={() => setSelectedConns(prev => prev.includes(conn.id) ? prev.filter(x => x !== conn.id) : [...prev, conn.id])}
              />
              <span>{conn.name} ({conn.kind.toUpperCase()})</span>
            </label>
          ))}
          {selectedConns.length > 0 && runMode === "fixture" && (
            <span className="muted" style={{ color: "#e5a445" }}>
              External sources require <strong>Live Groq tools</strong> execution mode.
            </span>
          )}
        </div>
      )}

      <div className="composer-settings">
        <div>
          <label htmlFor="mc-type">Workflow</label>
          <select id="mc-type" value={missionType} disabled={disabled} onChange={e => setMissionType(e.target.value as MissionType | "auto")}>
            <option value="auto">Auto-detect from objective</option>
            {Object.entries(missionLabels).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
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
          <label htmlFor="mc-mode">Execution</label>
          <select id="mc-mode" value={runMode} disabled={disabled} onChange={e => setRunMode(e.target.value === "live" ? "live" : "fixture")}>
            <option value="fixture">Deterministic tools</option>
            <option value="live" disabled={!live.enabled}>
              Live Groq tools {live.enabled ? `(${live.model})` : "(add key in Settings)"}
            </option>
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
        <div className="composer-cta-group">
          {onSaveTemplate && objective.trim().length >= 5 && (
            <button
              type="button"
              className="secondary-button"
              disabled={disabled}
              onClick={() => onSaveTemplate({
                title: objective.trim().slice(0, 60),
                missionType: missionType === "auto" ? "custom" : missionType,
                objective: objective.trim(),
                executionMode,
                threshold,
              })}
            >
              <Bookmark size={15} /> Save
            </button>
          )}
          <button type="button" className="primary-button" disabled={disabled || uploading} onClick={submit}>
            <Sparkles size={15} /> {t("Assign mission", "मिशन सौंपें")} <ArrowUpRight size={16} />
          </button>
        </div>
      </div>

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {message && <p className="form-feedback" role="status">{message}</p>}

      <div className="template-strip">
        <span className="muted">Try a starter template (explicit synthetic examples):</span>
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
