import { describe, expect, it } from "vitest";
import { discover, discoverTeam } from "../src/domain/discovery";
import { agentFixture } from "../src/fixtures/agents";

describe("automatic agent discovery", () => {
  it("chooses permitted independent agents and explains rejected candidates", () => {
    const team = discoverTeam(agentFixture, "atlas");
    expect(team.analyst.selected?.id).toBe("kepler");
    expect(team.verifier.selected?.id).toBe("echo");
    expect(team.analyst.candidates.find(c => c.agentId === "rogue")?.reason).toBe("disabled");
  });
  it("changes winners when reputation changes rather than hardcoding names", () => {
    const registry = agentFixture.map(a => a.id === "nova" ? { ...a, reputation: 70 } : a);
    expect(discoverTeam(registry, "atlas").analyst.selected?.id).toBe("nova");
  });
  it("excludes wrong permissions, wrong scope, and already assigned identities", () => {
    const registry = [
      ...agentFixture,
      { ...agentFixture[0], id: "foreign", scopeId: "another", capabilities: ["analyze" as const], permissions: ["attendance:read" as const], reputation: 100 },
      { ...agentFixture[1], id: "denied", permissions: [], reputation: 99 },
    ];
    const result = discover(registry, { scopeId: "fixture", capability: "analyze", permission: "attendance:read", excludeIds: ["nova"] });
    expect(result.selected?.id).toBe("kepler");
    expect(result.candidates.find(c => c.agentId === "foreign")?.reason).toBe("wrong_scope");
    expect(result.candidates.find(c => c.agentId === "denied")?.reason).toBe("permission_denied");
  });
  it("fails closed if no qualified agent exists", () => {
    expect(discover([agentFixture[0]], { scopeId: "fixture", capability: "analyze", permission: "attendance:read", excludeIds: ["atlas"] }).selected).toBeNull();
  });
});
