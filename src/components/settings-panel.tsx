"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, Trash2, Zap } from "lucide-react";
import { PreferenceControls, usePreferences } from "./preferences";

type ProviderStatus = {
  configured: boolean;
  source: "account" | "server" | "none";
  maskedKey: string | null;
  selectedModel: string;
  lastTestedAt: string | null;
  lastStatus: string | null;
  supportedModels: { id: string; label: string; toolCalling: boolean }[];
  serverFallbackAvailable: boolean;
};

export function SettingsPanel({
  demoMode,
  onProviderChanged,
}: {
  demoMode: boolean;
  onProviderChanged?: () => void;
}) {
  const { t, theme, setTheme } = usePreferences();
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [keyVisible, setKeyVisible] = useState(false);
  const [model, setModel] = useState("openai/gpt-oss-20b");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/provider", { cache: "no-store" });
      if (!res.ok) return;
      const data: ProviderStatus = await res.json();
      setStatus(data);
      setModel(data.selectedModel);
    } catch {
      /* non-fatal */
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/settings/provider", { cache: "no-store", signal: controller.signal })
      .then(async res => {
        if (!res.ok) return;
        const data: ProviderStatus = await res.json();
        if (controller.signal.aborted) return;
        setStatus(data);
        setModel(data.selectedModel);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function saveKey(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/settings/provider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: apiKey.trim(), model }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Could not save key").replaceAll("_", " "));
      setApiKey("");
      setStatus(data);
      setMessage("API key encrypted and saved server-side. Never exposed to the browser or any LLM.");
      onProviderChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save key.");
    } finally {
      setBusy(false);
    }
  }

  async function updateModel(nextModel: string) {
    setModel(nextModel);
    if (status?.source !== "account") return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/settings/provider", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: nextModel }),
      });
      if (res.ok) {
        setStatus(await res.json());
        setMessage(`Model updated to ${nextModel}.`);
        onProviderChanged?.();
      }
    } finally {
      setBusy(false);
    }
  }

  async function testKey() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/settings/provider", { method: "PUT" });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "Test failed").replaceAll("_", " "));
      if (data.ok) setMessage(`Groq connection verified (${data.model}, ${data.latencyMs}ms).`);
      else setError(`Groq test failed: ${String(data.reason).replaceAll("_", " ")}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection test failed.");
    } finally {
      setBusy(false);
    }
  }

  async function removeKey() {
    if (!window.confirm("Delete your saved encrypted Groq API key?")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/settings/provider", { method: "DELETE" });
      if (!res.ok) throw new Error("Could not delete key.");
      setStatus(await res.json());
      setMessage("Saved Groq key deleted.");
      onProviderChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="customer-panel">
      <h2>{t("Settings & AI Provider", "सेटिंग्स और AI प्रदाता")}</h2>
      <p className="muted">
        {t(
          "Configure your free Groq API key for real tool calling, voice dictation, and live synthesis. Credentials are encrypted with AES-256-GCM server-side.",
          "वास्तविक टूल कॉलिंग और लाइव संश्लेषण के लिए अपनी Groq API कुंजी सुरक्षित रूप से जोड़ें।",
        )}
      </p>

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {message && <p className="form-feedback" role="status">{message}</p>}

      <div className="panel-card settings-card">
        <div className="connection-item-head">
          <h3 style={{ display: "flex", alignItems: "center", gap: 8, margin: 0 }}><KeyRound size={17} /> Groq API Key & Model</h3>
          <span className={status?.configured ? "success" : "muted"}>
            {status?.source === "account"
              ? `Saved (${status.maskedKey})`
              : status?.source === "server"
                ? "Using server default"
                : "Not configured"}
          </span>
        </div>

        <form onSubmit={saveKey} className="connector-form">
          <label htmlFor="groq-model">Model (tool calling enabled)</label>
          <select id="groq-model" value={model} onChange={e => void updateModel(e.target.value)} disabled={busy}>
            {(status?.supportedModels ?? [
              { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B (fast, free-tier friendly)", toolCalling: true },
              { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B (higher reasoning)", toolCalling: true },
              { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B Versatile", toolCalling: true },
              { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B Instant", toolCalling: true },
            ]).map(m => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>

          <label htmlFor="groq-key">{status?.source === "account" ? "Replace Groq API key" : "Enter your Groq API key"}</label>
          <div className="pw-wrap">
            <input
              id="groq-key"
              type={keyVisible ? "text" : "password"}
              autoComplete="off"
              value={apiKey}
              onChange={e => setApiKey(e.target.value)}
              placeholder="gsk_…"
              minLength={16}
              maxLength={256}
            />
            <button type="button" className="pw-toggle" aria-label={keyVisible ? "Hide API key" : "Show API key"} onClick={() => setKeyVisible(v => !v)}>
              {keyVisible ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <div className="button-row">
            <button className="primary-button" type="submit" disabled={busy || apiKey.trim().length < 16}>
              Save encrypted key
            </button>
            <button className="secondary-button" type="button" disabled={busy || !status?.configured} onClick={() => void testKey()}>
              <Zap size={15} /> Test connection
            </button>
            {status?.source === "account" && (
              <button className="compact-button danger" type="button" disabled={busy} onClick={() => void removeKey()}>
                <Trash2 size={14} /> Delete key
              </button>
            )}
          </div>
        </form>
        {status?.lastStatus && (
          <p className="muted source-note">
            <CheckCircle2 size={13} aria-hidden="true" /> Status: {status.lastStatus}
            {status.lastTestedAt ? ` · ${new Date(status.lastTestedAt).toLocaleString()}` : ""}
          </p>
        )}
      </div>

      <div className="settings-row">
        <div>
          <h3>{t("Appearance", "रूप और रंग")}</h3>
          <p>{t("Choose Dark, Light, or follow your operating system theme.", "डार्क, लाइट या सिस्टम थीम चुनें।")}</p>
        </div>
        <div className="entry-tabs" style={{ margin: 0 }}>
          {(["dark", "light", "system"] as const).map(opt => (
            <button key={opt} type="button" className={theme === opt ? "active-entry" : ""} onClick={() => setTheme(opt)}>
              {opt[0].toUpperCase() + opt.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-row">
        <div>
          <h3>{t("Interface language", "इंटरफ़ेस भाषा")}</h3>
          <p>{t("UI language is independent of voice input/output language.", "UI भाषा आवाज़ इनपुट/आउटपुट भाषा से अलग है।")}</p>
        </div>
        <PreferenceControls />
      </div>

      <details className="panel-card">
        <summary>{t("Contextual help", "सहायता")}</summary>
        <p className="muted">
          Deterministic execution verifies numeric totals, comparisons, data quality audits, and quote citations locally without LLM cost.
          Live Groq mode adds real tool-calling synthesis within your selected execution budget (Fast / Balanced / Thorough).
          If Groq returns an error or rate limit, the mission fails honestly instead of substituting fake results.
        </p>
      </details>

      {!demoMode && (
        <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
          Looking to update your name, email, password, avatar, or delete your account? Open <strong>Profile</strong> from the header bar.
        </p>
      )}
    </section>
  );
}
