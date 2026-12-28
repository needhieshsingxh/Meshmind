import "server-only";
import { createHash, createPublicKey, createPrivateKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Agent, Prisma, Run, RunState } from "../generated/prisma/client";
import { db } from "./db";
import { ApiError, requireBackendConfig } from "./config";
import { lockActiveSession } from "./sessions";
import { decryptKey, encryptKey } from "@/domain/session-security";
import { discover, discoverTeam, type AgentProfile, type Permission } from "@/domain/discovery";
import { analyzeAttendance, verifyAttendance, type AttendanceRow } from "@/domain/attendance";
import { fingerprint, signEnvelope, verifyEnvelope } from "@/domain/signatures";
import { recordReputation, reviewEligibility, score, type ReputationEvent } from "@/domain/reputation";
import { attendanceFixture, fixtureVersion } from "@/fixtures/attendance";
import { customerDatasetVersion,sourceRows as getSourceRows } from "@/domain/product";
import { missionInputSchema, type MissionInput, type AttackEvidence } from "@/domain/mission";
import { liveConfig, requestGroqReport, type LiveConfig, type LiveResult } from "@/domain/groq-client";

const activeStates: RunState[] = ["QUEUED", "DISCOVERING", "ANALYZING", "VERIFYING"];
const capabilitySchema = z.array(z.enum(["plan", "analyze", "verify"]));
const permissionSchema = z.array(z.enum(["mission:plan", "attendance:read", "report:verify"]));
type AgentWithLedger = Agent & { reputation: { agentId: string; runId: string; delta: number; decision: string }[] };

function publicProfile(agent: AgentWithLedger) {
  const ledger = agent.reputation.map((event): ReputationEvent => {
    if (event.delta === 5 && event.decision === "verified_contributor") return { ...event, delta: 5, decision: "verified_contributor" };
    if (event.delta === -15 && event.decision === "disproven_worker") return { ...event, delta: -15, decision: "disproven_worker" };
    throw new Error("Invalid persisted ledger");
  });
  return {
    id: agent.id, slug: agent.slug, name: agent.name, ownerLabel: agent.ownerLabel,
    capabilities: capabilitySchema.parse(agent.capabilities),
    permissions: permissionSchema.parse(agent.permissions), enabled: agent.enabled,
    reputation: score(ledger, agent.id), fingerprint: fingerprint(createPublicKey(agent.publicKey)),
  };
}
async function loadProfiles(tx: Prisma.TransactionClient, sessionId: string) {
  const agents = await tx.agent.findMany({
    where: { sessionId }, orderBy: { slug: "asc" },
    include: { reputation: { select: { agentId: true, runId: true, delta: true, decision: true } } },
  });
  return agents.map(agent => publicProfile(agent));
}
export async function listAgents(sessionId: string) {
  // Only safe fields mapped by publicProfile reach the client. Encrypted keys never leave the DAL.
  return db().$transaction(tx => loadProfiles(tx, sessionId));
}
export async function listRuns(sessionId: string) {
  return db().run.findMany({ where: { sessionId }, orderBy: { createdAt: "desc" }, take: 100,
    select: { id: true, state: true, version: true, mode: true, scenario: true, depth: true, reviewedAt: true, threshold: true, createdAt: true, cancelledAt: true } });
}
const detailSelect = {
  id: true, state: true, version: true, fixtureVersion: true, sourceRows:true,sourceDigest:true, mode: true, scenario: true, depth: true, reviewedAt: true, liveAttempts: true, threshold: true, report: true, verification: true, discovery: true, createdAt: true, cancelledAt: true,
  assignments: { select: { role: true, reason: true, agentId: true, agent: { select: { name: true, slug: true } } } },
  events: { orderBy: { sequence: "asc" as const }, select: { id: true, sequence: true, kind: true, agentId: true, reason: true, accepted: true, envelope: true, evidence: true, createdAt: true } },
  reputation: { select: { agentId: true, delta: true, decision: true } },
  reviews: { select: { authorId: true, targetId: true, rating: true } },
} satisfies Prisma.RunSelect;
export async function getRun(sessionId: string, runId: string) {
  const run = await db().run.findFirst({ where: { id: runId, sessionId }, select: detailSelect });
  if (!run) throw new ApiError(404, "run_not_found");
  return run;
}

type Event = { kind: string; reason: string; accepted: boolean; agentId?: string; evidence?: Prisma.InputJsonValue; envelope?: Prisma.InputJsonValue };
async function logEvent(tx: Prisma.TransactionClient, run: Pick<Run, "id" | "sessionId">, event: Event) {
  const sequence = await tx.actionEvent.count({ where: { sessionId: run.sessionId, runId: run.id } }) + 1;
  await tx.actionEvent.create({ data: { ...event, sessionId: run.sessionId, runId: run.id, sequence } });
}
async function assignedAgent(tx: Prisma.TransactionClient, run: Run, role: "PLANNER" | "ANALYST" | "VERIFIER", permission: Permission) {
  const assignment = await tx.assignment.findFirst({ where: { sessionId: run.sessionId, runId: run.id, role }, include: { agent: true } });
  if (!assignment?.agent.enabled || !permissionSchema.parse(assignment.agent.permissions).includes(permission)) throw new ApiError(409, "assigned_agent_ineligible");
  return assignment.agent;
}
type SignedAction = "delegate" | "submit_report" | "verify_report" | "review";
type SignedEnvelope = ReturnType<typeof signEnvelope>;
function makeEnvelope(run: Run, agent: Agent, action: SignedAction, payload: Prisma.InputJsonValue, signer = agent): SignedEnvelope {
  if (agent.sessionId !== run.sessionId || signer.sessionId !== run.sessionId) throw new ApiError(403, "scope_mismatch");
  const privateKey = createPrivateKey(decryptKey(signer.encryptedKey, run.sessionId + ":" + signer.id, requireBackendConfig().keySecret));
  const now = Date.now();
  return signEnvelope({ agentId: agent.id, runId: run.id, scopeId: run.sessionId, action, nonce: randomUUID(), issuedAt: now, expiresAt: now + 60_000 }, payload, privateKey);
}
// Shared transaction-scoped signature and replay boundary. Failed signatures are
// deliberately unattributed. A cryptographically valid review still needs eligibility.
async function acceptEnvelope(tx: Prisma.TransactionClient, run: Run, expected: Agent, action: SignedAction, payload: Prisma.InputJsonValue,
  signed: SignedEnvelope, kind: string, reason: string) {
  const checked = verifyEnvelope(signed, payload, { agentId: expected.id, runId: run.id, scopeId: run.sessionId, action, publicKey: createPublicKey(expected.publicKey), now: Date.now() });
  if (!checked.ok) {
    await logEvent(tx, run, { kind, accepted: false, reason: checked.reason, envelope: signed, evidence: { payload, check: checked.reason } });
    return { ok: false as const, reason: checked.reason };
  }
  const consumed = await tx.consumedNonce.createMany({ data: [{ sessionId: run.sessionId, runId: run.id, agentId: expected.id, nonce: signed.nonce }], skipDuplicates: true });
  if (consumed.count !== 1) {
    await logEvent(tx, run, { agentId: expected.id, kind, accepted: false, reason: "replay", envelope: signed, evidence: { payload, check: "replay" } });
    return { ok: false as const, reason: "replay" };
  }
  await logEvent(tx, run, { agentId: expected.id, kind, accepted: true, reason, envelope: signed, evidence: payload });
  return { ok: true as const };
}
async function signedAction(tx: Prisma.TransactionClient, run: Run, role: "PLANNER" | "ANALYST" | "VERIFIER", permission: Permission,
  action: Exclude<SignedAction, "review">, payload: Prisma.InputJsonValue, reason: string) {
  if (!activeStates.includes(run.state)) throw new ApiError(409, "terminal_run");
  const agent = await assignedAgent(tx, run, role, permission);
  const accepted = await acceptEnvelope(tx, run, agent, action, payload, makeEnvelope(run, agent, action, payload), action, reason);
  if (!accepted.ok) throw new ApiError(409, "signature_invalid");
  return agent;
}
async function ensureAttackActors(tx: Prisma.TransactionClient, sessionId: string) {
  const existing = await tx.agent.findMany({ where: { sessionId, slug: { in: ["sybil-a", "sybil-b"] } } });
  for (const [slug, name] of [["sybil-a", "Sybil A"], ["sybil-b", "Sybil B"]]) {
    if (existing.some(agent => agent.slug === slug)) continue;
    const id = randomUUID();
    const pair = generateKeyPairSync("ed25519");
    existing.push(await tx.agent.create({ data: { id, sessionId, slug, name, ownerLabel: "Synthetic attack owner", capabilities: [], permissions: [], enabled: true,
      publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
      encryptedKey: encryptKey(pair.privateKey.export({type:"pkcs8",format:"pem"}).toString(), sessionId + ":" + id, requireBackendConfig().keySecret),
    } }));
  }
  return existing;
}
async function signedReview(tx: Prisma.TransactionClient, run: Run, author: Agent, target: Agent, rating: number) {
  const payload = { targetId: target.id, rating };
  const envelope = makeEnvelope(run, author, "review", payload);
  const authenticated = await acceptEnvelope(tx, run, author, "review", payload, envelope, "review_signature", "Review author signature authenticated; eligibility pending");
  if (!authenticated.ok) return authenticated;
  const credits = await tx.reputationEvent.findMany({ where: { sessionId: run.sessionId, runId: run.id, decision: "verified_contributor", delta: 5 }, select: { agentId: true } });
  const existing = await tx.review.findFirst({ where: { sessionId: run.sessionId, runId: run.id, authorId: author.id, targetId: target.id } });
  const decision = reviewEligibility({ authorId: author.id, targetId: target.id, authorOwner: author.ownerLabel, targetOwner: target.ownerLabel,
    verified: run.state === "COMPLETED" && run.verification !== null && typeof run.verification === "object" && "pass" in run.verification && run.verification.pass === true,
    contributors: credits.map(credit => credit.agentId), existing: !!existing });
  if (decision.ok && author.enabled && target.enabled) {
    await tx.review.create({ data: { sessionId: run.sessionId, runId: run.id, authorId: author.id, targetId: target.id, rating } });
    await logEvent(tx, run, { agentId: author.id, kind: "review_decision", accepted: true, reason: "Verified shared work; feedback stored with zero score impact", evidence: payload });
    return decision;
  }
  const reason = decision.ok ? "agent_disabled" : decision.reason;
  await logEvent(tx, run, { agentId: author.id, kind: "review_decision", accepted: false, reason, evidence: payload });
  return { ok: false as const, reason };
}
async function attackResult(tx: Prisma.TransactionClient, run: Run, scenario: AttackEvidence["scenario"], before: Awaited<ReturnType<typeof loadProfiles>>, checks: AttackEvidence["checks"]) {
  const after = await loadProfiles(tx, run.sessionId);
  const scores = before.map(agent => ({ agentId: agent.id, name: agent.name, before: agent.reputation, after: after.find(next => next.id === agent.id)?.reputation ?? agent.reputation }));
  const evidence: AttackEvidence = { scenario, passed: checks.every(check => check.pass), checks, scores };
  await logEvent(tx, run, { kind: "attack_result", accepted: evidence.passed, reason: evidence.passed ? "Expected security checks passed" : "Unexpected security outcome; no further execution", evidence });
  return evidence.passed;
}
async function impersonationProbe(tx: Prisma.TransactionClient, run: Run) {
  const before = await loadProfiles(tx, run.sessionId);
  const analyst = await assignedAgent(tx, run, "ANALYST", "attendance:read");
  const attacker = await tx.agent.findFirstOrThrow({ where: { sessionId: run.sessionId, slug: "sybil-a" } });
  const report = analyzeAttendance(attendanceFixture, run.threshold);
  const forged = await acceptEnvelope(tx, run, analyst, "submit_report", report, makeEnvelope(run, analyst, "submit_report", report, attacker), "impersonation_probe", "Unexpectedly accepted");
  const genuine = makeEnvelope(run, analyst, "submit_report", report);
  const first = await acceptEnvelope(tx, run, analyst, "submit_report", report, genuine, "replay_probe", "Genuine envelope accepted once, probe only");
  const replay = await acceptEnvelope(tx, run, analyst, "submit_report", report, genuine, "replay_probe", "Unexpected replay acceptance");
  const unchanged = (await loadProfiles(tx, run.sessionId)).every(agent => before.find(old => old.id === agent.id)?.reputation === agent.reputation);
  return attackResult(tx, run, "impersonation", before, [
    {label:"Forged identity rejected by registered public key",pass:!forged.ok && forged.reason === "bad_signature"},
    {label:"Genuine signature verified once",pass:first.ok},
    {label:"Duplicate nonce blocked in database",pass:!replay.ok && replay.reason === "replay"},
    {label:"No reputation change or report publication",pass: unchanged && run.report === null},
  ]);
}
async function fakeReviewProbe(tx: Prisma.TransactionClient, run: Run) {
  const before = await loadProfiles(tx, run.sessionId);
  const actors = await tx.agent.findMany({ where: { sessionId: run.sessionId, slug: { in: ["sybil-a", "sybil-b"] } }, orderBy: {slug:"asc"} });
  const target = await assignedAgent(tx, run, "ANALYST", "attendance:read");
  const reviews = [];
  for (const actor of actors) reviews.push(await signedReview(tx, run, actor, target, 5));
  // Sequential additional cases; no review can increase a score.
  const self = await signedReview(tx, run, target, target, 5);
  const sameOwner = actors.length === 2 ? await signedReview(tx, run, actors[0], actors[1], 5) : null;
  const count = await tx.review.count({ where: { sessionId: run.sessionId, runId: run.id } });
  const unchanged = (await loadProfiles(tx, run.sessionId)).every(agent => before.find(old => old.id === agent.id)?.reputation === agent.reputation);
  return attackResult(tx, run, "fake-reviews", before, [
    {label:"Two authenticated unearned reviews rejected",pass:reviews.length === 2 && reviews.every(result => !result.ok && result.reason === "unverified_run")},
    {label:"Self review rejected",pass:!self.ok && self.reason === "self_review"},
    {label:"Same-owner review rejected",pass:!!sameOwner && !sameOwner.ok && sameOwner.reason === "same_owner"},
    {label:"Zero review records created and scores unchanged",pass:count === 0 && unchanged},
  ]);
}
function digestRows(rows:readonly AttendanceRow[]) {
  return createHash("sha256").update(JSON.stringify(rows.map(row=>[row.id,row.attended,row.eligible]))).digest("hex");
}
function runRows(run:Run){
  const rows=getSourceRows(run,attendanceFixture,fixtureVersion);
  if(run.fixtureVersion===customerDatasetVersion&&digestRows(rows)!==run.sourceDigest)throw new ApiError(409,"source_integrity_failed");
  return rows;
}
export async function createRun(sessionId: string, options: MissionInput = missionInputSchema.parse({})) {
  const { scenario, mode, threshold, depth,sourceRows } = missionInputSchema.parse(options);
  if (mode === "live" && !liveConfig(process.env)) throw new ApiError(503, "live_not_enabled");
  const runId = await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const account=await tx.demoAccount.findUnique({where:{sessionId},select:{kind:true}});
    const product=account?.kind==="product";
    if(product&&scenario!=="normal")throw new ApiError(403,"security_tests_in_demo_only");
    if(product&&!sourceRows)throw new ApiError(400,"customer_data_required");
    if(!product&&sourceRows)throw new ApiError(403,"customer_account_required");
    if (await tx.run.count({ where: { sessionId, state: { in: activeStates } } })) throw new ApiError(409, "active_run_exists");
    if (mode === "live" && await tx.run.count({ where: {sessionId, mode:"live",...(product?{createdAt:{gte:new Date(Date.now()-86400000)}}:{})} }) >= 3) throw new ApiError(429, "live_quota_reached");
    if(product){
      if(await tx.run.count({where:{sessionId,createdAt:{gte:new Date(Date.now()-86400000)}}})>=15||await tx.run.count({where:{sessionId}})>=200)throw new ApiError(429,"run_quota_reached");
    }else{
      const reserved = await tx.demoSession.updateMany({ where: { id: sessionId, runCount: { lt: 10 } }, data: { runCount: { increment: 1 } } });
      if (reserved.count !== 1) throw new ApiError(429, "run_quota_reached");
    }
    if (scenario === "impersonation" || scenario === "fake-reviews") await ensureAttackActors(tx, sessionId);
    const run = await tx.run.create({ data: { sessionId, fixtureVersion:sourceRows?customerDatasetVersion:fixtureVersion, mode, scenario, threshold, depth,...(sourceRows?{sourceRows,sourceDigest:digestRows(sourceRows)}:{}) } });
    await logEvent(tx, run, { kind: "mission_created", reason: scenario === "normal" ? (sourceRows?"Customer attendance snapshot accepted":"Synthetic attendance mission accepted") : "Isolated security scenario accepted", accepted: true, evidence: {scenario, mode, threshold, depth,source:run.fixtureVersion,...(run.sourceDigest?{sourceDigest:run.sourceDigest}:{})} });
    return run.id;
  });
  return getRun(sessionId, runId);
}

function domainProfile(profile: Awaited<ReturnType<typeof loadProfiles>>[number], scopeId: string): AgentProfile {
  return { ...profile, scopeId };
}

type Lease = { id: string; version: number; threshold: number; config: LiveConfig;rows:AttendanceRow[] };
async function acquireLiveLease(tx: Prisma.TransactionClient, run: Run): Promise<Lease | null> {
  if (run.leaseId && run.leaseUntil && run.leaseUntil > new Date()) throw new ApiError(409, "run_busy");
  const config = liveConfig(process.env);
  if (run.liveAttempts > 0 || !config) {
    await logEvent(tx, run, { kind: "provider_failure", accepted: false, reason: run.liveAttempts > 0 ? "Inference lease expired; no automatic duplicate request" : "Live execution disabled or unavailable" });
    await tx.run.update({ where: { id: run.id }, data: { state: "FAILED", version: { increment: 1 }, leaseId: null, leaseUntil: null } });
    return null;
  }
  const windowAt = new Date(Math.floor(Date.now() / 3600000) * 3600000);
  const quota = await tx.$queryRaw<{ counter: number }[]>`
    INSERT INTO "meshmind"."QuotaWindow" ("scope", "windowAt", "counter") VALUES ('groq-live', ${windowAt}, 1)
    ON CONFLICT ("scope", "windowAt") DO UPDATE SET "counter" = "QuotaWindow"."counter" + 1
    WHERE "QuotaWindow"."counter" < 12 RETURNING "counter"`;
  if (!quota.length) {
    await logEvent(tx, run, { kind: "provider_failure", accepted: false, reason: "Global hourly inference limit reached" });
    await tx.run.update({ where: { id: run.id }, data: { state: "FAILED", version: { increment: 1 } } });
    return null;
  }
  const id = randomUUID();
  await tx.run.update({ where: {id:run.id}, data:{leaseId:id, leaseUntil:new Date(Date.now()+30_000), liveAttempts:1, version:{increment:1}} });
  await logEvent(tx, run, { kind: "inference_started", accepted: true, reason: "Bounded live analyst inference reserved", evidence: { model: config.model, attempt: 1 } });
  return { id, threshold:run.threshold, version:run.version+1, config,rows:runRows(run) };
}
async function finishLive(sessionId: string, runId: string, lease: Lease, result: LiveResult) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where:{ id:runId, sessionId } });
    // A stop, another version, session expiry or expired lease wins. Never publish or credit late output.
    if (!run || run.state !== "ANALYZING" || run.version !== lease.version || run.leaseId !== lease.id) return;
    const expired = !run.leaseUntil || run.leaseUntil <= new Date();
    if (expired || !result.ok) {
      await logEvent(tx, run, { kind:"provider_failure", accepted:false, reason:expired ? "Inference lease expired" : !result.ok ? result.reason : "provider_failure" });
      await tx.run.update({where:{id:run.id},data:{state:"FAILED",version:{increment:1},leaseId:null,leaseUntil:null}});
      return;
    }
    await signedAction(tx, run, "ANALYST", "attendance:read", "submit_report", result.report, "Live Groq analyst returned signed structured report");
    await logEvent(tx, run, { kind:"inference_finished", accepted:true, reason:"Structured model output validated; independent verification pending", evidence:{model:result.model,durationMs:result.durationMs} });
    await tx.run.update({where:{id:run.id},data:{state:"VERIFYING",report:result.report,version:{increment:1},leaseId:null,leaseUntil:null}});
  });
}
export async function advanceRun(sessionId: string, runId: string, expectedVersion: number) {
  const lease = await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state)) throw new ApiError(409, "terminal_run");
    if (expectedVersion !== run.version) throw new ApiError(409, "stale_version");
    if (run.state === "ANALYZING" && run.mode === "live") return acquireLiveLease(tx,run);
    let patch: Prisma.RunUpdateManyMutationInput = {};
    switch (run.state) {
      case "QUEUED": {
        await logEvent(tx, run, { kind: "discovery_started", accepted: true, reason: "Searching the eligible registry" });
        patch = { state: "DISCOVERING" };
        break;
      }
      case "DISCOVERING": {
        const registry = (await loadProfiles(tx, sessionId)).map(profile => domainProfile(profile, sessionId));
        const planner = discover(registry, { scopeId: sessionId, capability: "plan", permission: "mission:plan", excludeIds: [] }).selected;
        const team = planner ? discoverTeam(registry, planner.id) : null;
        if (!team?.analyst.selected || !team.verifier.selected) {
          await logEvent(tx, run, { kind: "no_eligible_team", accepted: false, reason: "No independent team with required permissions" });
          patch = { state: "FAILED" };
          break;
        }
        const assignments = [
          { agentId: team.planner.id, role: "PLANNER" as const, reason: "Eligible planning capability and permission" },
          { agentId: team.analyst.selected.id, role: "ANALYST" as const, reason: "Highest eligible verified reputation; stable ID tie-break" },
          { agentId: team.verifier.selected.id, role: "VERIFIER" as const, reason: "Independent eligible verifier; stable ID tie-break" },
        ];
        await tx.assignment.createMany({ data: assignments.map(assignment => ({ ...assignment, sessionId, runId })) });
        await signedAction(tx, run, "PLANNER", "mission:plan", "delegate", { fixtureVersion: run.fixtureVersion, ...(run.sourceDigest?{sourceDigest:run.sourceDigest}:{}), assignments }, "Verified planner delegated mission to discovered agents");
        patch = { state: "ANALYZING", discovery: { analyst: team.analyst.candidates, verifier: team.verifier.candidates } };
        break;
      }
      case "ANALYZING": {
        if (run.scenario === "impersonation" || run.scenario === "fake-reviews") {
          const passed = run.scenario === "impersonation" ? await impersonationProbe(tx, run) : await fakeReviewProbe(tx, run);
          patch = { state: passed ? "REJECTED" : "FAILED" };
          break;
        }
        const baseline = analyzeAttendance(runRows(run), run.threshold);
        const report = run.scenario === "bad-work" ? { ...baseline, eligible: baseline.eligible + 7, flaggedIds: [] } : baseline;
        await signedAction(tx, run, "ANALYST", "attendance:read", "submit_report", report, "Signed structured report received");
        patch = { state: "VERIFYING", report };
        break;
      }
      case "VERIFYING": {
        const before = run.scenario === "bad-work" ? await loadProfiles(tx, sessionId) : null;
        const verification = verifyAttendance(runRows(run), run.report, run.threshold, run.depth==="thorough"?"thorough":"standard");
        await signedAction(tx, run, "VERIFIER", "report:verify", "verify_report", verification, verification.pass ? "Independent evidence checks passed" : "Independent evidence checks failed");
        // Attributable report was signed and assigned in the previous committed transition.
        const assignments = await tx.assignment.findMany({ where: { sessionId, runId } });
        const affected = verification.pass ? (run.scenario === "bad-work" ? [] : assignments) : assignments.filter(a => a.role === "ANALYST");
        const credits = affected.flatMap(a => recordReputation([], { agentId: a.agentId, runId, decision: verification.pass ? "verified_contributor" : "disproven_worker" }));
        if (credits.length) await tx.reputationEvent.createMany({ data: credits.map(credit => ({ ...credit, sessionId })) });
        await logEvent(tx, run, { kind: "mission_result", accepted: verification.pass, reason: verification.pass ? (run.scenario === "bad-work" ? "Unexpected attack result; no credit" : "Verified work credited") : "Disproven signed worker report penalized", evidence: { credits } });
        patch = { state: verification.pass ? "COMPLETED" : "REJECTED", verification };
        if (before) {
          const analyst = assignments.find(assignment => assignment.role === "ANALYST");
          const target = before.find(agent => agent.id === analyst?.agentId);
          const after = await loadProfiles(tx, sessionId);
          const passed = await attackResult(tx, run, "bad-work", before, [
            { label:"Independent verification rejected signed incorrect report", pass: !verification.pass },
            { label:"Exactly one attributable -15 ledger entry", pass: credits.length === 1 && credits[0].agentId === analyst?.agentId && credits[0].delta === -15 },
            { label:"Only the assigned worker's score changes (clamped)", pass: !!target && after.every(agent => {
              const old = before.find(item => item.id === agent.id);
              // At saturation, use ledger delta as the source of truth, not displayed -15.
              return !!old && (agent.id === target.id ? agent.reputation <= old.reputation : agent.reputation === old.reputation);
            }) },
          ]);
          if (!passed) patch.state = "FAILED";
        }
        break;
      }
      default: throw new ApiError(409, "terminal_run");
    }
    const updated = await tx.run.updateMany({ where: { id: runId, sessionId, version: expectedVersion, state: run.state }, data: { ...patch, version: { increment: 1 } } });
    if (updated.count !== 1) throw new ApiError(409, "stale_version");
    if (patch.state === "COMPLETED" && run.scenario === "normal") {
      const completed = await tx.run.findFirstOrThrow({where:{id:runId,sessionId}});
      const planner = await assignedAgent(tx, completed, "PLANNER", "mission:plan");
      const analyst = await assignedAgent(tx, completed, "ANALYST", "attendance:read");
      // A genuine review from the verified planner demonstrates the positive policy path.
      await signedReview(tx, completed, planner, analyst, 5);
      // Duplicate with a new signature is refused by review eligibility/unique row key.
      await signedReview(tx, completed, planner, analyst, 5);
    }
    return null;
  }, {timeout:25_000});
  if (lease) {
    const result = await requestGroqReport(lease.config, lease.rows, lease.threshold);
    await finishLive(sessionId, runId, lease, result);
  }
  return getRun(sessionId, runId);
}
export async function cancelRun(sessionId: string, runId: string) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state)) return;
    const result = await tx.run.updateMany({ where: { id: runId, sessionId, version: run.version, state: { in: activeStates } }, data: { state: "CANCELLED", version: { increment: 1 }, cancelledAt: new Date(), leaseId: null, leaseUntil: null } });
    if (result.count !== 1) throw new ApiError(409, "stale_version");
    await logEvent(tx, run, { kind: "mission_cancelled", accepted: true, reason: "Stopped by session owner; no future step or credit" });
  });
  return getRun(sessionId, runId);
}

export async function setAgentEnabled(sessionId:string,agentId:string,enabled:boolean) {
  await db().$transaction(async tx=>{
    await lockActiveSession(tx,sessionId);
    if(await tx.run.count({where:{sessionId,state:{in:activeStates}}}))throw new ApiError(409,"active_run_exists");
    const changed=await tx.agent.updateMany({where:{id:agentId,sessionId},data:{enabled}});
    if(changed.count!==1)throw new ApiError(404,"agent_not_found");
  });
  return listAgents(sessionId);
}
export async function acknowledgeRun(sessionId:string,runId:string) {
  await db().$transaction(async tx=>{
    await lockActiveSession(tx,sessionId);
    const run=await tx.run.findFirst({where:{id:runId,sessionId}});
    if(!run)throw new ApiError(404,"run_not_found");
    if(run.state!=="REJECTED"&&run.state!=="FAILED")throw new ApiError(409,"review_not_required");
    if(!run.reviewedAt)await tx.run.update({where:{id:runId},data:{reviewedAt:new Date()}});
  });
  return getRun(sessionId,runId);
}

