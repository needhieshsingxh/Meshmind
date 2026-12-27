import { discoverTeam } from "@/domain/discovery";
import { agentFixture } from "@/fixtures/agents";

export function NetworkPreview() {
  const team = discoverTeam(agentFixture, "atlas");
  return <div className="network-visual" aria-label="Illustration of the synthetic fixture team, selected using the discovery policy">
    <div className="network-grid" aria-hidden="true"/>
    <div className="orbit orbit-outer" aria-hidden="true"/><div className="orbit orbit-inner" aria-hidden="true"/>
    <div className="link-line line-one" aria-hidden="true"/><div className="link-line line-two" aria-hidden="true"/>
    <div className="node node-planner"><span className="node-core" aria-hidden="true"/><div><strong>{team.planner.name}</strong><small>Planner</small></div></div>
    <div className="node node-analyst"><span className="node-core" aria-hidden="true"/><div><strong>{team.analyst.selected?.name ?? "Unavailable"}</strong><small>Analyst</small></div></div>
    <div className="node node-verifier"><span className="node-core" aria-hidden="true"/><div><strong>{team.verifier.selected?.name ?? "Unavailable"}</strong><small>Verifier</small></div></div>
    <span className="preview-label">SYNTHETIC NETWORK PREVIEW</span>
  </div>;
}
