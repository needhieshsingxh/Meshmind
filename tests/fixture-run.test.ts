import { describe, expect, it } from "vitest";
import { runFixture } from "../src/domain/fixture-run";

describe("isolated fixture and attack harness", () => {
  it("discovers distinct identities, verifies real work, rewards each contributor once", () => {
    const run = runFixture("normal");
    expect(run.outcome).toBe("verified");
    expect(new Set(run.team.map(a => a.fingerprint)).size).toBe(3);
    expect(run.verification?.pass).toBe(true);
    expect(run.reputation.every(a => a.before === 50 && a.after === 55)).toBe(true);
    expect(run.ledger).toHaveLength(3);
  });
  it("rejects impersonation and replay with no guessed victim or attacker penalty", () => {
    const run = runFixture("impersonation");
    expect(run.outcome).toBe("impersonation_and_replay_rejected");
    expect(run.events).toEqual(expect.arrayContaining([expect.objectContaining({ reason: "bad_signature", agentId: null, accepted: false }), expect.objectContaining({ reason: "replay", accepted: false })]));
    expect(run.reputation.every(a => a.before === a.after)).toBe(true);
  });
  it("rejects signed fake reviews without shared verified work", () => {
    const run = runFixture("fake-reviews");
    expect(run.outcome).toBe("unearned_reviews_rejected");
    expect(run.events.filter(e => e.reason === "unverified_run")).toHaveLength(2);
    expect(run.reputation.every(a => a.before === a.after)).toBe(true);
  });
  it("rejects signed but false work and penalizes only the actual worker", () => {
    const run = runFixture("bad-work");
    expect(run.outcome).toBe("bad_work_rejected");
    expect(run.verification?.pass).toBe(false);
    expect(run.ledger).toEqual([expect.objectContaining({ agentId: run.team[1].id, delta: -15 })]);
    expect(run.reputation.find(a => a.agentId === run.team[1].id)?.after).toBe(35);
  });
});
