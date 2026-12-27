import { generateKeyPairSync, randomUUID, type KeyObject } from "node:crypto";
import { analyzeAttendance, verifyAttendance } from "./attendance";
import { discoverTeam } from "./discovery";
import { agentFixture } from "../fixtures/agents";
import { attendanceFixture, fixtureVersion } from "../fixtures/attendance";
import { fingerprint, signEnvelope, verifyEnvelope } from "./signatures";
import { recordReputation, reviewEligibility, score, type ReputationEvent } from "./reputation";

export type Scenario = "normal" | "impersonation" | "fake-reviews" | "bad-work";
type Action = "delegate" | "submit_report" | "verify_report" | "review";

// Isolated deterministic computation, ephemeral signing keys and nonce set.
// Not a persistent runtime or a live LLM. Tests and CLI use the same policy functions.
export function runFixture(scenario: Scenario) {
  const scopeId = "fixture";
  const runId = randomUUID();
  const now = Date.now();
  const team = discoverTeam(agentFixture, "atlas");
  const planner = team.planner;
  const worker = team.analyst.selected;
  const verifier = team.verifier.selected;
  if (!worker || !verifier) throw new Error("No eligible team");
  const actors = [...agentFixture.map(a => a.id), "sybil-a", "sybil-b"];
  const keys = new Map(actors.map(id => [id, generateKeyPairSync("ed25519")]));
  function key(id: string) {
    const pair = keys.get(id);
    if (!pair) throw new Error("Unknown fixture identity");
    return pair;
  }
  const consumed = new Set<string>();
  const events: { agentId: string | null; action: Action; accepted: boolean; reason: string; nonce: string }[] = [];
  let ledger: ReputationEvent[] = [];
  function envelope(agentId: string, action: Action, payload: unknown, signingKey: KeyObject = key(agentId).privateKey) {
    return signEnvelope({ agentId, runId, scopeId, action, nonce: randomUUID(), issuedAt: now, expiresAt: now + 60_000 }, payload, signingKey);
  }
  function check(signed: ReturnType<typeof envelope>, payload: unknown, expectedAgent: string, action: Action) {
    const result = verifyEnvelope(signed, payload, { agentId: expectedAgent, runId, scopeId, action, publicKey: key(expectedAgent).publicKey, now });
    if (!result.ok) {
      events.push({ agentId: null, action, accepted: false, reason: result.reason, nonce: signed.nonce });
      return false;
    }
    const nonceKey = expectedAgent + ":" + signed.nonce;
    if (consumed.has(nonceKey)) {
      events.push({ agentId: expectedAgent, action, accepted: false, reason: "replay", nonce: signed.nonce });
      return false;
    }
    consumed.add(nonceKey);
    events.push({ agentId: expectedAgent, action, accepted: true, reason: "signature_valid", nonce: signed.nonce });
    return true;
  }

  const baseline = analyzeAttendance(attendanceFixture);
  const assignment = { analyst: worker.id, verifier: verifier.id, fixtureVersion };
  if (!check(envelope(planner.id, "delegate", assignment), assignment, planner.id, "delegate")) throw new Error("Planner signature failed");
  const report = scenario === "bad-work" ? { ...baseline, eligible: baseline.eligible + 7, flaggedIds: [] } : baseline;
  let verification: ReturnType<typeof verifyAttendance> | null = null;
  let outcome: string;
  if (scenario === "impersonation") {
    const forged = envelope(worker.id, "submit_report", report, key("sybil-a").privateKey);
    const accepted = check(forged, report, worker.id, "submit_report");
    // Genuine envelope accepted cryptographically once, replay rejected. This isolated
    // signature check does not terminally complete the attacked run or award credit.
    const genuine = envelope(worker.id, "submit_report", report);
    const first = check(genuine, report, worker.id, "submit_report");
    const replay = check(genuine, report, worker.id, "submit_report");
    outcome = !accepted && first && !replay ? "impersonation_and_replay_rejected" : "unexpected_attack_outcome";
  } else if (scenario === "fake-reviews") {
    let acceptedReviews = 0;
    for (const authorId of ["sybil-a", "sybil-b"]) {
      const payload = { targetId: worker.id, rating: 5 };
      const signed = envelope(authorId, "review", payload);
      if (check(signed, payload, authorId, "review")) {
        const result = reviewEligibility({ authorId, targetId: worker.id, authorOwner: authorId, targetOwner: worker.ownerLabel, verified: false, contributors: [], existing: false });
        events.push({ agentId: authorId, action: "review", accepted: result.ok, reason: result.ok ? "eligible_review" : result.reason, nonce: signed.nonce });
        if (result.ok) acceptedReviews++;
      }
    }
    outcome = acceptedReviews === 0 ? "unearned_reviews_rejected" : "unexpected_attack_outcome";
  } else {
    const signed = envelope(worker.id, "submit_report", report);
    if (!check(signed, report, worker.id, "submit_report")) throw new Error("Worker signature failed");
    verification = verifyAttendance(attendanceFixture, report);
    const evidence = { pass: verification.pass, checks: verification.checks };
    if (!check(envelope(verifier.id, "verify_report", evidence), evidence, verifier.id, "verify_report")) throw new Error("Verifier signature failed");
    if (verification.pass) {
      for (const id of [planner.id, worker.id, verifier.id]) {
        ledger = recordReputation(ledger, { agentId: id, runId, decision: "verified_contributor" });
      }
      outcome = "verified";
    } else {
      ledger = recordReputation(ledger, { agentId: worker.id, runId, decision: "disproven_worker" });
      outcome = "bad_work_rejected";
    }
  }
  return {
    mode: "deterministic-fixture" as const, fixtureVersion, runId, scenario, outcome,
    team: [planner, worker, verifier].map(a => ({ id: a.id, name: a.name, fingerprint: fingerprint(key(a.id).publicKey) })),
    discovery: { analyst: team.analyst.candidates, verifier: team.verifier.candidates },
    events, verification, ledger,
    reputation: [...new Set([planner.id, worker.id, verifier.id, ...(scenario === "impersonation" ? ["sybil-a"] : scenario === "fake-reviews" ? ["sybil-a", "sybil-b"] : [])])].map(agentId => ({ agentId, before: score([], agentId), after: score(ledger, agentId) })),
  };
}
