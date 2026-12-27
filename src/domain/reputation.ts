type Decision = "verified_contributor" | "disproven_worker" | "unattributed";
export type ReputationEvent = { agentId: string; runId: string; decision: Exclude<Decision, "unattributed">; delta: 5 | -15 };

export function score(events: readonly ReputationEvent[], agentId: string) {
  return Math.max(0, Math.min(100, 50 + events.filter(e => e.agentId === agentId).reduce((sum, e) => sum + e.delta, 0)));
}

// Called only from trusted terminal-run policy; database transaction/unique constraint required in persistence layer.
export function recordReputation(events: readonly ReputationEvent[], input: { agentId: string; runId: string; decision: Decision }): ReputationEvent[] {
  if (input.decision === "unattributed") return [...events];
  const existing = events.find(event => event.agentId === input.agentId && event.runId === input.runId);
  if (existing) {
    if (existing.decision !== input.decision) throw new Error("Conflicting terminal reputation decision");
    return [...events];
  }
  return [...events, { ...input, decision: input.decision, delta: input.decision === "verified_contributor" ? 5 : -15 }];
}

type ReviewRequest = { authorId: string; targetId: string; authorOwner: string; targetOwner: string; verified: boolean; contributors: readonly string[]; existing: boolean };
export function reviewEligibility(input: ReviewRequest): { ok: true } | { ok: false; reason: string } {
  if (input.authorId === input.targetId) return { ok: false, reason: "self_review" };
  if (input.authorOwner === input.targetOwner) return { ok: false, reason: "same_owner" };
  if (!input.verified) return { ok: false, reason: "unverified_run" };
  if (!input.contributors.includes(input.authorId) || !input.contributors.includes(input.targetId)) return { ok: false, reason: "no_shared_work" };
  if (input.existing) return { ok: false, reason: "duplicate" };
  return { ok: true };
}
