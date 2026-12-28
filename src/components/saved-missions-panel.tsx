"use client";

import { useCallback, useEffect, useState } from "react";
import { Bookmark, Copy, Play, Trash2 } from "lucide-react";
import { missionLabels, type ExecutionMode, type MissionType } from "@/domain/mission-engine";
import { usePreferences } from "./preferences";

export type SavedMissionItem = {
  id: string;
  title: string;
  description: string;
  missionType: MissionType;
  objective: string;
  executionMode: ExecutionMode;
  depth: "standard" | "thorough";
  threshold: number;
  createdAt: string;
  updatedAt: string;
};

export function SavedMissionsPanel({
  onRunSaved,
}: {
  onRunSaved: (item: { objective: string; missionType: MissionType; executionMode: ExecutionMode; threshold: number }) => void;
}) {
  const { t } = usePreferences();
  const [items, setItems] = useState<SavedMissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editObjective, setEditObjective] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/saved-missions", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load saved missions.");
      const data = await res.json();
      setItems(data.savedMissions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load saved missions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/saved-missions", { cache: "no-store", signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error("Failed to load saved missions.");
        const data = await res.json();
        if (!controller.signal.aborted) setItems(data.savedMissions ?? []);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load saved missions.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function duplicate(id: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/saved-missions/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "duplicate" }),
      });
      if (!res.ok) throw new Error("Could not duplicate template.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Duplicate failed.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this saved mission?")) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/saved-missions/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not delete template.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(id: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/saved-missions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: editTitle, objective: editObjective }),
      });
      if (!res.ok) throw new Error("Could not update template.");
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="customer-panel">
      <h2>{t("Saved Missions", "सहेजे गए मिशन")}</h2>
      <p className="muted">Reusable mission templates stored privately in your workspace. Load any template back into Mission Control to attach fresh files and rerun.</p>
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {loading ? (
        <p className="muted">Loading saved missions…</p>
      ) : !items.length ? (
        <div className="empty-panel">
          <Bookmark size={22} />
          <h3>No saved missions yet</h3>
          <p>Use the Save button in Mission Control to save any objective as a reusable template.</p>
        </div>
      ) : (
        <div className="saved-list">
          {items.map(item => (
            <article key={item.id} className="panel-card saved-item">
              {editing === item.id ? (
                <div className="connector-form" style={{ margin: 0 }}>
                  <input value={editTitle} onChange={e => setEditTitle(e.target.value)} aria-label="Mission title" />
                  <textarea value={editObjective} onChange={e => setEditObjective(e.target.value)} rows={3} aria-label="Mission objective" />
                  <div className="button-row">
                    <button type="button" className="primary-button" disabled={busy} onClick={() => void saveEdit(item.id)}>Save changes</button>
                    <button type="button" className="secondary-button" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="connection-item-head">
                    <div>
                      <span className="pill-label">{missionLabels[item.missionType] ?? item.missionType}</span>
                      <h3>{item.title}</h3>
                    </div>
                    <small className="muted">{item.executionMode}</small>
                  </div>
                  <p className="muted">{item.objective}</p>
                  <div className="button-row">
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => onRunSaved({ objective: item.objective, missionType: item.missionType, executionMode: item.executionMode, threshold: item.threshold })}
                    >
                      <Play size={14} /> Load & run
                    </button>
                    <button type="button" className="compact-button" onClick={() => { setEditing(item.id); setEditTitle(item.title); setEditObjective(item.objective); }}>
                      Edit
                    </button>
                    <button type="button" className="compact-button" disabled={busy} onClick={() => void duplicate(item.id)}>
                      <Copy size={13} /> Duplicate
                    </button>
                    <button type="button" className="compact-button danger" disabled={busy} onClick={() => void remove(item.id)}>
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
