import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { AgentAvatar } from "@/components/agent-avatar";
import { analyzeAttendance, verifyAttendance } from "@/domain/attendance";
import { discoverTeam } from "@/domain/discovery";
import { agentFixture } from "@/fixtures/agents";
import { attendanceFixture, fixtureVersion } from "@/fixtures/attendance";

export const metadata: Metadata = { title: "Sample evidence preview" };

export default function PreviewPage() {
  const team = discoverTeam(agentFixture, "atlas");
  const report = analyzeAttendance(attendanceFixture);
  const verification = verifyAttendance(attendanceFixture, report);
  const selected = [team.planner, team.analyst.selected, team.verifier.selected].filter(a => a !== null);

  return (
    <>
      <SiteHeader />
      <main className="preview-page">
        <p className="eyebrow">Optional template fixture · {fixtureVersion}</p>
        <h1>Sample verified evidence</h1>
        <p className="intro">
          Read-only preview of Meshmind’s deterministic discovery and independent verification engine running an optional attendance template. This is not a live model call or saved session.
        </p>
        <div className="workbench">
          <section className="pane">
            <h2>Discovered team</h2>
            <ol className="team-list">
              {selected.map((agent, idx) => (
                <li key={agent.id}>
                  <AgentAvatar
                    identity={agent.id}
                    name={agent.name}
                    capabilities={agent.capabilities}
                    accentColor={agent.accentColor}
                    size="sm"
                    state={idx === 2 ? "completed" : "idle"}
                  />
                  <div>
                    <strong>{agent.name}</strong>
                    <span>{agent.capabilities.join(", ")} · {agent.ownerLabel}</span>
                    <code>{agent.permissions.join(", ")}</code>
                  </div>
                  <b>{agent.reputation}</b>
                </li>
              ))}
            </ol>
            <h3>Analyst candidates</h3>
            <ul className="candidate-list">
              {team.analyst.candidates.map(candidate => (
                <li key={candidate.agentId}>
                  <span>{candidate.agentId}</span>
                  <span>{candidate.reason.replaceAll("_", " ")}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="pane">
            <h2>Independent verification</h2>
            <p className={verification.pass ? "success" : "danger"}>{verification.pass ? "✓ Fixture verified" : "Verification failed"}</p>
            <dl className="metrics">
              <div><dt>Students</dt><dd>{report.students}</dd></div>
              <div><dt>Below {report.threshold}%</dt><dd>{report.flaggedIds.length}</dd></div>
              <div><dt>Weighted attendance</dt><dd>{report.eligible ? (report.attended / report.eligible * 100).toFixed(1) + "%" : "Unknown"}</dd></div>
            </dl>
            <p>Attended / eligible days: <strong>{report.attended} / {report.eligible}</strong></p>
            <p>Flagged: <code>{report.flaggedIds.join(", ") || "None"}</code></p>
            <p>Unknown: <code>{report.unknownIds.join(", ") || "None"}</code></p>
            <ul className="check-list">
              {verification.checks.map(check => (
                <li key={check.field}>
                  <span className={check.pass ? "success" : "danger"}>{check.pass ? "✓" : "×"}</span> {check.field}
                </li>
              ))}
            </ul>
          </section>
        </div>
        <section className="table-section">
          <h2>Synthetic input</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Student ID</th><th>Attended</th><th>Eligible</th><th>Attendance</th></tr></thead>
              <tbody>
                {attendanceFixture.map(row => (
                  <tr key={row.id}>
                    <td>{row.id}</td>
                    <td>{row.attended}</td>
                    <td>{row.eligible}</td>
                    <td>{row.eligible ? (100 * row.attended / row.eligible).toFixed(1) + "%" : "Unknown"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}
