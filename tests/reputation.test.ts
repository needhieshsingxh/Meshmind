import { describe, expect, it } from "vitest";
import { score, recordReputation, reviewEligibility, type ReputationEvent } from "../src/domain/reputation";

describe("reputation and review policy", () => {
  it("awards verified work once and penalizes attributable disproven work only", () => {
    const ledger: ReputationEvent[] = [];
    const reward = { agentId: "nova", runId: "mission", decision: "verified_contributor" as const };
    const once = recordReputation(ledger, reward);
    expect(score(once, "nova")).toBe(55);
    expect(recordReputation(once, reward)).toEqual(once);
    expect(score(recordReputation(once, { agentId: "nova", runId: "bad", decision: "disproven_worker" }), "nova")).toBe(40);
    expect(score(recordReputation(once, { agentId: "nova", runId: "forged", decision: "unattributed" }), "nova")).toBe(55);
  });
  it("rejects fake, same-owner, self, unverified and duplicate reviews", () => {
    const base = { authorId: "nova", targetId: "sentinel", authorOwner: "owner-a", targetOwner: "owner-b", verified: true, contributors: ["nova", "sentinel"], existing: false };
    expect(reviewEligibility(base)).toEqual({ ok: true });
    expect(reviewEligibility({ ...base, authorId: "sybil" })).toEqual({ ok: false, reason: "no_shared_work" });
    expect(reviewEligibility({ ...base, targetOwner: "owner-a" })).toEqual({ ok: false, reason: "same_owner" });
    expect(reviewEligibility({ ...base, targetId: "nova" })).toEqual({ ok: false, reason: "self_review" });
    expect(reviewEligibility({ ...base, verified: false })).toEqual({ ok: false, reason: "unverified_run" });
    expect(reviewEligibility({ ...base, existing: true })).toEqual({ ok: false, reason: "duplicate" });
  });
});
