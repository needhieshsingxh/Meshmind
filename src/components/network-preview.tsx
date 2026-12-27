import { discoverTeam } from "@/domain/discovery";
import { agentFixture } from "@/fixtures/agents";
import { attendanceFixture } from "@/fixtures/attendance";
import { analyzeAttendance, verifyAttendance } from "@/domain/attendance";
import { CinematicPreview, type WalkthroughStep } from "./cinematic-preview";

export function NetworkPreview() {
  const team = discoverTeam(agentFixture, "atlas");
  const report = analyzeAttendance(attendanceFixture);
  const verification = verifyAttendance(attendanceFixture, report);
  const chosen = team.analyst.selected;
  const verifier = team.verifier.selected;
  const steps: [WalkthroughStep, WalkthroughStep, WalkthroughStep] = [
    {
      phase: "Discover", name: team.planner.name, role: "Planner", activity: "Find eligible agents",
      detail: "Capability, permissions and reputation determine the team. The planner does not choose agents by name.",
      evidence: [
        { label: "Analyst selected", value: chosen?.name ?? "Unavailable" },
        { label: "Verifier selected", value: verifier?.name ?? "Unavailable" },
      ],
    },
    {
      phase: "Collaborate", name: chosen?.name ?? "Unavailable", role: "Analyst", activity: "Analyze attendance",
      detail: "The selected analyst examines the synthetic records and produces a structured report using the mission threshold.",
      evidence: [
        { label: "Student records", value: String(report.students) },
        { label: "Below " + report.threshold + "%", value: String(report.flaggedIds.length) },
      ],
    },
    {
      phase: "Verify", name: verifier?.name ?? "Unavailable", role: "Verifier", activity: "Check the report",
      detail: "An independent calculation checks the report against the fixture rather than trusting the analyst's claim.",
      evidence: [
        { label: "Independent checks", value: verification.checks.filter(check => check.pass).length + "/" + verification.checks.length },
        { label: "Fixture result", value: verification.pass ? "Verified" : "Rejected" },
      ],
    },
  ];
  return <CinematicPreview steps={steps}/>;
}
