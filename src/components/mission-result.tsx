"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowUpRight, Check, Download, ShieldCheck, Square, Volume2, X } from "lucide-react";
import { artifactToCsv, artifactToMarkdown, type MissionArtifact, type MissionVerification } from "@/domain/mission-engine";
import { usePreferences } from "./preferences";
import { ResultCharts } from "./result-charts";
import { VoiceWidget } from "./voice-widget";
import type { getRun } from "@/server/runs";

type Run = Awaited<ReturnType<typeof getRun>>;

export function MissionResult({ run, onQaAdded, voiceEnabled = false }: { run: Run; onQaAdded?: (updated: Run) => void; voiceEnabled?: boolean }) {
  const { t, lang } = usePreferences();
  const artifact = run.artifact as unknown as MissionArtifact | null;
  const verification = run.verification as unknown as MissionVerification | null;

  const [question, setQuestion] = useState("");
  const [qaBusy, setQaBusy] = useState(false);
  const [qaError, setQaError] = useState("");
  const [whatIfDelta, setWhatIfDelta] = useState(15);

  // Browser SpeechSynthesis (optional spoken output with voice selector + stop)
  const [ttsSupported, setTtsSupported] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState("");
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const frame = requestAnimationFrame(() => setTtsSupported(true));
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      if (!selectedVoice && list.length) {
        const preferred = list.find(v => v.lang.startsWith(lang)) ?? list[0];
        setSelectedVoice(preferred.voiceURI);
      }
    };
    const voiceFrame = requestAnimationFrame(loadVoices);
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(voiceFrame);
      window.speechSynthesis.cancel();
    };
  }, [lang, selectedVoice]);

  if (!artifact) return null;

  function speak() {
    if (!ttsSupported || !artifact) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(`${artifact.title}. ${artifact.summary}`);
    const match = voices.find(v => v.voiceURI === selectedVoice);
    if (match) utter.voice = match;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  }

  function stopSpeaking() {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }

  function downloadFile(name: string, content: string, type: string) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function askQuestion(e: FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setQaBusy(true);
    setQaError("");
    try {
      const res = await fetch(`/api/runs/${run.id}/qa`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question.trim(), lang }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Question failed").replaceAll("_", " "));
      setQuestion("");
      // Refresh run so persisted qaEntries render.
      const runRes = await fetch(`/api/runs/${run.id}`, { cache: "no-store" });
      if (runRes.ok) {
        const refreshed = await runRes.json();
        onQaAdded?.(refreshed.run);
      }
    } catch (err) {
      setQaError(err instanceof Error ? err.message : "Could not answer question.");
    } finally {
      setQaBusy(false);
    }
  }

  const verified = run.state === "COMPLETED" && verification?.pass === true;
  const primaryStat = artifact.columnStats?.[0];
  const projectedTotal = primaryStat ? Math.round(primaryStat.sum * (1 + whatIfDelta / 100) * 100) / 100 : 0;

  return (
    <section className="customer-panel mission-result" aria-label="Mission deliverable">
      <div className="decision-report-head">
        <div>
          <span className="pill-label">
            {artifact.executionMode === "groq_tools" ? `Groq tool calling · ${artifact.model}` : "Deterministic verified tool run"}
          </span>
          <h2>{artifact.title}</h2>
          <p className="muted">{artifact.summary}</p>
        </div>
        <div className="decision-report-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => downloadFile(`meshmind-${run.id.slice(0, 8)}.md`, artifactToMarkdown(artifact, run.id, verified), "text/markdown")}
          >
            <Download size={15} /> Markdown
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => downloadFile(`meshmind-${run.id.slice(0, 8)}.csv`, artifactToCsv(artifact), "text/csv")}
          >
            <Download size={15} /> CSV
          </button>
          <button type="button" className="secondary-button" onClick={() => window.print()}>
            Print / PDF
          </button>
        </div>
      </div>

      {ttsSupported && (
        <div className="tts-bar">
          {!speaking ? (
            <button type="button" className="compact-button" onClick={speak}>
              <Volume2 size={14} /> {t("Read summary aloud", "सारांश सुनें")}
            </button>
          ) : (
            <button type="button" className="compact-button stop-button" onClick={stopSpeaking}>
              <Square size={13} /> {t("Stop speaking", "पढ़ना बंद करें")}
            </button>
          )}
          {voices.length > 0 && (
            <select aria-label="Select speech voice" value={selectedVoice} onChange={e => setSelectedVoice(e.target.value)}>
              {voices.slice(0, 12).map(v => (
                <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>
              ))}
            </select>
          )}
        </div>
      )}

      {verification && (
        <div className={`evidence-verdict ${verified ? "success" : "danger"}`} style={{ marginTop: 14 }}>
          {verified ? <ShieldCheck size={20} /> : <AlertTriangle size={20} />}
          <strong>
            {verified ? "Independently verified deliverable" : "Verification failed"}
          </strong>
          <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
            · {verification.verifiedClaims} verified claim(s)
            {verification.unverifiedClaims ? `, ${verification.unverifiedClaims} unverified` : ""}
          </span>
        </div>
      )}

      {artifact.securityNotes.length > 0 && (
        <div className="workspace-error" role="status">
          <strong>Security containment notice:</strong> {artifact.securityNotes.join(" ")}
        </div>
      )}

      {artifact.metrics.length > 0 && (
        <dl className="metrics mission-metrics">
          {artifact.metrics.map(m => (
            <div key={m.label}>
              <dt>{m.label}</dt>
              <dd>{m.value}</dd>
              {m.detail && <small>{m.detail}</small>}
            </div>
          ))}
        </dl>
      )}

      <ResultCharts artifact={artifact} />

      {artifact.highlights.length > 0 && (
        <div className="result-block">
          <h3>{t("Verified deterministic findings", "सत्यापित निश्चयात्मक निष्कर्ष")}</h3>
          <ul className="result-bullets">
            {artifact.highlights.map((h, i) => <li key={i}>{h}</li>)}
          </ul>
        </div>
      )}

      {artifact.llmSynthesis && (
        <div className="panel-card" style={{ marginTop: 14, borderLeft: "3px solid #e5a445" }}>
          <span className="pill-label" style={{ color: "#e5a445" }}>
            Unverified AI synthesis · {artifact.llmSynthesis.model} (excluded from verification & reputation credit)
          </span>
          <p style={{ marginTop: 6 }}>{artifact.llmSynthesis.summary}</p>
          {artifact.llmSynthesis.highlights.length > 0 && (
            <ul className="result-bullets" style={{ marginTop: 8 }}>
              {artifact.llmSynthesis.highlights.map((h, i) => <li key={i}>{h}</li>)}
            </ul>
          )}
        </div>
      )}

      {artifact.tables.map(table => (
        <div className="result-block" key={table.title}>
          <h3>{table.title}</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>{table.columns.map(col => <th key={col}>{col}</th>)}</tr>
              </thead>
              <tbody>
                {table.rows.map((row, rIdx) => (
                  <tr key={rIdx}>{row.map((cell, cIdx) => <td key={cIdx}>{cell === null ? "—" : String(cell)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {artifact.extracted && (artifact.extracted.dates.length > 0 || artifact.extracted.currencies.length > 0 || artifact.extracted.percentages.length > 0) && (
        <div className="result-block">
          <h3>Extracted facts</h3>
          <div className="id-list">
            {artifact.extracted.dates.map(d => <code key={`d-${d}`}>Date: {d}</code>)}
            {artifact.extracted.currencies.map(c => <code key={`c-${c}`}>{c}</code>)}
            {artifact.extracted.percentages.map(p => <code key={`p-${p}`}>{p}</code>)}
          </div>
        </div>
      )}

      {artifact.citations.length > 0 && (
        <div className="result-block">
          <h3>Source citations</h3>
          <ul className="result-checks">
            {artifact.citations.map((c, idx) => (
              <li key={idx}>
                {c.verified ? <Check size={14} className="success" /> : <AlertTriangle size={14} className="danger" />}
                <span><strong>{c.source}:</strong> “{c.quote}”</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {verification && (
        <div className="result-block">
          <h3>Independent verification checks</h3>
          <ul className="result-checks">
            {verification.checks.map(c => (
              <li key={c.field}>
                {c.pass ? <Check size={15} className="success" /> : <X size={15} className="danger" />}
                <span>{c.label}{c.detail ? ` — ${c.detail}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {artifact.toolTrace.length > 0 && (
        <div className="result-block">
          <h3>Tool execution trace</h3>
          <ul className="result-checks">
            {artifact.toolTrace.map((entry, idx) => (
              <li key={idx}>
                {entry.ok ? <Check size={14} className="success" /> : <X size={14} className="danger" />}
                <span><code>{entry.tool}</code> — {entry.summary}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {run.state === "COMPLETED" && (
        <div className="result-tools">
          <section>
            <h3>{t("Ask your result", "परिणाम से सवाल पूछें")}</h3>
            <p className="muted">Answers are grounded strictly in this verified mission artifact and persisted to run history.</p>
            <form onSubmit={askQuestion} style={{ alignItems: "center" }}>
              <input
                aria-label="Follow-up question"
                value={question}
                onChange={e => setQuestion(e.target.value)}
                placeholder="Ask about summary, totals, quality, comparisons, or actions…"
                maxLength={300}
                required
              />
              <VoiceWidget
                voiceEnabled={voiceEnabled}
                mode="translate"
                compact
                disabled={qaBusy}
                onTranscript={txt => setQuestion(txt.slice(0, 300))}
                onError={msg => setQaError(msg)}
              />
              <button type="submit" className="compact-button" disabled={qaBusy}>
                {qaBusy ? "…" : t("Ask", "पूछें")} <ArrowUpRight size={14} />
              </button>
            </form>
            {qaError && <p className="form-feedback danger">{qaError}</p>}
            {run.qaEntries && run.qaEntries.length > 0 && (
              <div className="qa-history">
                {run.qaEntries.map(entry => (
                  <div className="evidence-answer" key={entry.id}>
                    <strong>Q: {entry.question}</strong>
                    <p>{entry.answer}</p>
                    {entry.source && <small>{entry.source}</small>}
                  </div>
                ))}
              </div>
            )}
          </section>

          {primaryStat ? (
            <section>
              <h3>{t("What-if scenario explorer", "क्या होगा यदि")}</h3>
              <p className="muted">Adjust assumptions on <strong>{primaryStat.column}</strong> without altering the signed artifact.</p>
              <label htmlFor="general-what-if">Change: <strong>{whatIfDelta >= 0 ? "+" : ""}{whatIfDelta}%</strong></label>
              <input id="general-what-if" type="range" min={-80} max={200} value={whatIfDelta} onChange={e => setWhatIfDelta(Number(e.target.value))} />
              <div className="compare-result">
                <span>Baseline total <strong>{primaryStat.sum}</strong></span>
                <ArrowUpRight size={16} />
                <span>Projected total <strong>{projectedTotal}</strong></span>
              </div>
            </section>
          ) : (
            <section>
              <h3>Sources & token usage</h3>
              <p className="muted">Sources: {artifact.sourceNames.join(", ") || "None"}</p>
              {run.tokenUsage ? (
                <p className="muted">
                  Model calls: {(run.tokenUsage as { calls?: number }).calls ?? 0} · Tool calls: {(run.tokenUsage as { toolCalls?: number }).toolCalls ?? 0} · Tokens: {(run.tokenUsage as { totalTokens?: number }).totalTokens ?? 0}
                </p>
              ) : (
                <p className="muted">Zero LLM tokens used (deterministic execution).</p>
              )}
            </section>
          )}
        </div>
      )}

      <details style={{ marginTop: 14 }}>
        <summary>Technical inspector (raw artifact JSON)</summary>
        <pre>{JSON.stringify({ traceId: run.traceId, artifact, verification }, null, 2)}</pre>
      </details>
    </section>
  );
}
