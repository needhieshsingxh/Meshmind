import type { AgentProfile } from "../domain/discovery";

export const agentFixture: readonly AgentProfile[] = [
  { id: "atlas", name: "Atlas", scopeId: "fixture", ownerLabel: "Synthetic owner A", capabilities: ["plan"], permissions: ["mission:plan"], enabled: true, reputation: 50 },
  { id: "nova", name: "Nova", scopeId: "fixture", ownerLabel: "Synthetic owner B", capabilities: ["analyze"], permissions: ["attendance:read"], enabled: true, reputation: 50 },
  { id: "kepler", name: "Kepler", scopeId: "fixture", ownerLabel: "Synthetic owner C", capabilities: ["analyze"], permissions: ["attendance:read"], enabled: true, reputation: 50 },
  { id: "sentinel", name: "Sentinel", scopeId: "fixture", ownerLabel: "Synthetic owner D", capabilities: ["verify"], permissions: ["report:verify"], enabled: true, reputation: 50 },
  { id: "echo", name: "Echo", scopeId: "fixture", ownerLabel: "Synthetic owner E", capabilities: ["verify"], permissions: ["report:verify"], enabled: true, reputation: 50 },
  { id: "rogue", name: "Rogue", scopeId: "fixture", ownerLabel: "Synthetic owner F", capabilities: ["analyze"], permissions: ["attendance:read"], enabled: false, reputation: 50 },
];
