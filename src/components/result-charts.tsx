"use client";

import type { MissionArtifact } from "@/domain/mission-engine";

export function ResultCharts({ artifact }: { artifact: MissionArtifact }) {
  const hasStats = !!artifact.columnStats?.length;
  const hasQuality = artifact.qualityScore !== undefined;
  const hasWhatIf = !!artifact.whatIf;
  const hasAttendance = !!artifact.attendance;

  if (!hasStats && !hasQuality && !hasWhatIf && !hasAttendance) return null;

  return (
    <div className="charts-grid" aria-label="Result visualizations">
      {hasQuality && (
        <figure className="chart-card">
          <figcaption>Data quality score</figcaption>
          <svg viewBox="0 0 120 120" width="118" height="118" role="img" aria-label={`Quality score ${artifact.qualityScore} out of 100`}>
            <circle cx="60" cy="60" r="46" fill="none" stroke="var(--line)" strokeWidth="10" />
            <circle
              cx="60"
              cy="60"
              r="46"
              fill="none"
              stroke={artifact.qualityScore! >= 80 ? "var(--verified)" : artifact.qualityScore! >= 50 ? "#E5A445" : "var(--danger)"}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={`${Math.round((artifact.qualityScore! / 100) * 289)} 289`}
              transform="rotate(-90 60 60)"
            />
            <text x="60" y="65" textAnchor="middle" fill="var(--text)" fontSize="22" fontWeight="700">{artifact.qualityScore}</text>
            <text x="60" y="81" textAnchor="middle" fill="var(--muted)" fontSize="10">/ 100</text>
          </svg>
        </figure>
      )}

      {hasStats && (() => {
        const cols = artifact.columnStats!.slice(0, 6);
        const maxVal = Math.max(...cols.map(c => Math.abs(c.sum)), 1);
        return (
          <figure className="chart-card chart-wide">
            <figcaption>Numeric column totals</figcaption>
            <div className="bar-chart">
              {cols.map(col => (
                <div className="bar-row" key={col.column}>
                  <span className="bar-label">{col.column}</span>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${Math.max(3, Math.round((Math.abs(col.sum) / maxVal) * 100))}%` }} />
                  </div>
                  <span className="bar-value">{col.sum.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </figure>
        );
      })()}

      {hasWhatIf && (() => {
        const w = artifact.whatIf!;
        const maxVal = Math.max(Math.abs(w.baselineTotal), Math.abs(w.proposedTotal), 1);
        return (
          <figure className="chart-card chart-wide">
            <figcaption>What-if projection · {w.column}</figcaption>
            <div className="bar-chart">
              <div className="bar-row">
                <span className="bar-label">Baseline</span>
                <div className="bar-track"><div className="bar-fill bar-muted" style={{ width: `${Math.round((Math.abs(w.baselineTotal) / maxVal) * 100)}%` }} /></div>
                <span className="bar-value">{w.baselineTotal.toLocaleString()}</span>
              </div>
              <div className="bar-row">
                <span className="bar-label">Projected ({w.percentDelta >= 0 ? "+" : ""}{w.percentDelta}%)</span>
                <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.round((Math.abs(w.proposedTotal) / maxVal) * 100)}%` }} /></div>
                <span className="bar-value">{w.proposedTotal.toLocaleString()}</span>
              </div>
            </div>
          </figure>
        );
      })()}

      {hasAttendance && (() => {
        const a = artifact.attendance!;
        const okCount = Math.max(0, a.students - a.flaggedIds.length - a.unknownIds.length);
        const total = Math.max(a.students, 1);
        return (
          <figure className="chart-card chart-wide">
            <figcaption>Attendance distribution ({a.threshold}% threshold)</figcaption>
            <div className="stacked-bar" role="img" aria-label={`${okCount} at or above threshold, ${a.flaggedIds.length} below, ${a.unknownIds.length} unknown`}>
              <span style={{ width: `${(okCount / total) * 100}%`, background: "var(--verified)" }} />
              <span style={{ width: `${(a.flaggedIds.length / total) * 100}%`, background: "var(--signal)" }} />
              <span style={{ width: `${(a.unknownIds.length / total) * 100}%`, background: "var(--line)" }} />
            </div>
            <div className="stacked-legend">
              <span><i style={{ background: "var(--verified)" }} /> ≥ {a.threshold}%: {okCount}</span>
              <span><i style={{ background: "var(--signal)" }} /> Below: {a.flaggedIds.length}</span>
              <span><i style={{ background: "var(--line)" }} /> Unknown: {a.unknownIds.length}</span>
            </div>
          </figure>
        );
      })()}
    </div>
  );
}
