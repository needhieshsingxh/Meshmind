export type Capability =
  | "plan"
  | "analyze"
  | "verify"
  | "research"
  | "extract"
  | "summarize"
  | "compare"
  | "quality"
  | "policy"
  | "integrate"
  | "whatif";

export type Permission =
  | "mission:plan"
  | "attendance:read"
  | "data:analyze"
  | "doc:read"
  | "source:read"
  | "report:verify"
  | "policy:check"
  | "connector:read";

export type AgentVisualRole =
  | "planner"
  | "analyst"
  | "researcher"
  | "verifier"
  | "security"
  | "integrations"
  | "custom";

export type AgentProfile = {
  id: string;
  scopeId: string;
  name: string;
  ownerLabel: string;
  roleTitle?: string | null;
  accentColor?: string | null;
  description?: string | null;
  isCustom?: boolean;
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

type Reason =
  | "wrong_scope"
  | "disabled"
  | "already_assigned"
  | "missing_capability"
  | "permission_denied"
  | "selected"
  | "lower_rank";

export type DiscoveryCandidate = { agentId: string; reason: Reason; reputation: number };

export const ALL_CAPABILITIES: readonly Capability[] = [
  "plan",
  "analyze",
  "verify",
  "research",
  "extract",
  "summarize",
  "compare",
  "quality",
  "policy",
  "integrate",
  "whatif",
];

export const ALL_PERMISSIONS: readonly Permission[] = [
  "mission:plan",
  "data:analyze",
  "doc:read",
  "source:read",
  "report:verify",
  "policy:check",
  "connector:read",
  "attendance:read",
];

export const AGENT_ACCENTS: Record<string, string> = {
  atlas: "#E85D32",
  nova: "#5B9BD5",
  kepler: "#9C7CE8",
  echo: "#4EC08A",
  sentinel: "#E5A445",
  orbit: "#47B5B8",
  rogue: "#8C939A",
};

export function inferAgentRole(slugOrName: string, capabilities: readonly string[]): AgentVisualRole {
  const key = slugOrName.toLowerCase();
  if (key.includes("atlas")) return "planner";
  if (key.includes("nova")) return "analyst";
  if (key.includes("kepler")) return "researcher";
  if (key.includes("echo")) return "verifier";
  if (key.includes("sentinel")) return "security";
  if (key.includes("orbit")) return "integrations";
  if (capabilities.includes("plan")) return "planner";
  if (capabilities.includes("integrate")) return "integrations";
  if (capabilities.includes("policy")) return "security";
  if (capabilities.includes("verify")) return "verifier";
  if (capabilities.includes("research") || capabilities.includes("extract")) return "researcher";
  if (capabilities.includes("analyze") || capabilities.includes("compare") || capabilities.includes("quality")) return "analyst";
  return "custom";
}

export function discover(agents: readonly AgentProfile[], request: Request) {
  const eligible: AgentProfile[] = [];
  const excluded: DiscoveryCandidate[] = [];
  for (const agent of agents) {
    const reason: Reason | null = agent.scopeId !== request.scopeId ? "wrong_scope"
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
    candidates: [
      ...eligible.map((a, index): DiscoveryCandidate => ({
        agentId: a.id,
        reputation: a.reputation,
        reason: index === 0 ? "selected" : "lower_rank",
      })),
      ...excluded,
    ],
  };
}

export function discoverTeam(agents: readonly AgentProfile[], plannerId: string) {
  const planner = agents.find(agent => agent.id === plannerId);
  if (!planner?.enabled || !planner.capabilities.includes("plan") || !planner.permissions.includes("mission:plan")) {
    throw new Error("Planner is not eligible");
  }
  const analyst = discover(agents, {
    scopeId: planner.scopeId,
    capability: "analyze",
    permission: "attendance:read",
    excludeIds: [planner.id],
  });
  const verifier = discover(agents, {
    scopeId: planner.scopeId,
    capability: "verify",
    permission: "report:verify",
    excludeIds: [planner.id, ...(analyst.selected ? [analyst.selected.id] : [])],
  });
  return { planner, analyst, verifier };
}

export function discoverMissionTeam(
  agents: readonly AgentProfile[],
  scopeId: string,
  specialistCapability: Capability,
  specialistPermission: Permission,
) {
  const plannerResult = discover(agents, {
    scopeId,
    capability: "plan",
    permission: "mission:plan",
    excludeIds: [],
  });
  const planner = plannerResult.selected;
  if (!planner) {
    return { planner: null, plannerCandidates: plannerResult.candidates, specialist: { selected: null, candidates: [] }, verifier: { selected: null, candidates: [] } };
  }
  // Try exact capability + permission first; fallback to general "analyze" only if permission matches.
  let specialist = discover(agents, {
    scopeId,
    capability: specialistCapability,
    permission: specialistPermission,
    excludeIds: [planner.id],
  });
  if (!specialist.selected && specialistCapability !== "analyze") {
    specialist = discover(agents, {
      scopeId,
      capability: "analyze",
      permission: specialistPermission,
      excludeIds: [planner.id],
    });
  }
  const excludeForVerifier = [planner.id, ...(specialist.selected ? [specialist.selected.id] : [])];
  const verifier = discover(agents, {
    scopeId,
    capability: "verify",
    permission: "report:verify",
    excludeIds: excludeForVerifier,
  });
  return { planner, plannerCandidates: plannerResult.candidates, specialist, verifier };
}
