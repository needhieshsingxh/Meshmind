import { CinematicPreview, type WalkthroughStep } from "./cinematic-preview";
import { AGENT_ACCENTS } from "@/domain/discovery";

export function NetworkPreview() {
  const steps: [WalkthroughStep, WalkthroughStep, WalkthroughStep] = [
    {
      phase: "Discover",
      identity: "atlas",
      name: "Atlas",
      role: "Planner",
      accentColor: AGENT_ACCENTS.atlas,
      activity: "Select eligible team",
      detail: "Atlas translates a mission objective into required capabilities and discovers qualified specialists by permission and verified reputation.",
      avatarState: "discovering",
      evidence: [
        { label: "Registry check", value: "Capability + permission" },
        { label: "Delegation", value: "Ed25519 signed envelope" },
      ],
    },
    {
      phase: "Collaborate",
      identity: "kepler",
      name: "Kepler",
      role: "Research & Data",
      accentColor: AGENT_ACCENTS.kepler,
      activity: "Execute scoped tools",
      detail: "The assigned specialist executes only authorized read-only tools across CSV, JSON, PDF, Markdown, or approved MCP/REST connections.",
      avatarState: "working",
      evidence: [
        { label: "Execution mode", value: "Tool-calling + deterministic" },
        { label: "Boundary", value: "No shell / SQL / arbitrary URL" },
      ],
    },
    {
      phase: "Verify",
      identity: "echo",
      name: "Echo",
      role: "Verifier",
      accentColor: AGENT_ACCENTS.echo,
      activity: "Audit claims independently",
      detail: "Echo independently recalculates numeric results and confirms cited quotes against immutable source snapshots before any reputation credit is recorded.",
      avatarState: "verifying",
      evidence: [
        { label: "Trust rule", value: "Deterministic ground truth" },
        { label: "Reputation", value: "+5 verified / -15 bad work" },
      ],
    },
  ];
  return <CinematicPreview steps={steps} />;
}
