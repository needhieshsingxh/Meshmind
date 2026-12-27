export type Capability = "plan" | "analyze" | "verify";
export type Permission = "mission:plan" | "attendance:read" | "report:verify";
export type AgentProfile = {
  id: string;
  scopeId: string;
  name: string;
  ownerLabel: string;
  capabilities: readonly Capability[];
  permissions: readonly Permission[];
  enabled: boolean;
  reputation: number;
};
type Request = {
  scopeId: string;
  capability: Capability;
  permission: Permission;
  excludeIds: readonly string[];
};
type Reason = "wrong_scope" | "disabled" | "already_assigned" | "missing_capability" | "permission_denied" | "selected" | "lower_rank";
type Candidate = { agentId: string; reason: Reason; reputation: number };

export function discover(agents: readonly AgentProfile[], request: Request) {
  const eligible: AgentProfile[] = [];
  const excluded: Candidate[] = [];
  for (const agent of agents) {
    const reason = agent.scopeId !== request.scopeId ? "wrong_scope"
      : !agent.enabled ? "disabled"
      : request.excludeIds.includes(agent.id) ? "already_assigned"
      : !agent.capabilities.includes(request.capability) ? "missing_capability"
      : !agent.permissions.includes(request.permission) ? "permission_denied"
      : null;
    if (reason) excluded.push({ agentId: agent.id, reason, reputation: agent.reputation });
    else eligible.push(agent);
  }
  eligible.sort((a, b) => b.reputation - a.reputation || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    selected: eligible[0] ?? null,
    candidates: [...eligible.map((a, index): Candidate => ({ agentId: a.id, reputation: a.reputation, reason: index === 0 ? "selected" : "lower_rank" })), ...excluded],
  };
}

export function discoverTeam(agents: readonly AgentProfile[], plannerId: string) {
  const planner = agents.find(agent => agent.id === plannerId);
  if (!planner?.enabled || !planner.capabilities.includes("plan") || !planner.permissions.includes("mission:plan")) throw new Error("Planner is not eligible");
  const analyst = discover(agents, { scopeId: planner.scopeId, capability: "analyze", permission: "attendance:read", excludeIds: [planner.id] });
  const verifier = discover(agents, { scopeId: planner.scopeId, capability: "verify", permission: "report:verify", excludeIds: [planner.id, ...(analyst.selected ? [analyst.selected.id] : [])] });
  return { planner, analyst, verifier };
}
