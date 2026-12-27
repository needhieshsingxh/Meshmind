import "server-only";
import { createPublicKey, createPrivateKey, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Agent, Prisma, Run, RunState } from "../generated/prisma/client";
import { db } from "./db";
import { ApiError, requireBackendConfig } from "./config";
import { lockActiveSession } from "./sessions";
import { decryptKey } from "@/domain/session-security";
import { discover, discoverTeam, type AgentProfile, type Permission } from "@/domain/discovery";
import { analyzeAttendance, verifyAttendance } from "@/domain/attendance";
import { fingerprint, signEnvelope, verifyEnvelope } from "@/domain/signatures";
import { recordReputation, score, type ReputationEvent } from "@/domain/reputation";
import { attendanceFixture, fixtureVersion } from "@/fixtures/attendance";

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
  return db().run.findMany({ where: { sessionId }, orderBy: { createdAt: "desc" }, take: 10,
    select: { id: true, state: true, version: true, mode: true, createdAt: true, cancelledAt: true } });
}
const detailSelect = {
  id: true, state: true, version: true, fixtureVersion: true, mode: true, threshold: true, report: true, verification: true, discovery: true, createdAt: true, cancelledAt: true,
  assignments: { select: { role: true, reason: true, agentId: true, agent: { select: { name: true, slug: true } } } },
  events: { orderBy: { sequence: "asc" as const }, select: { id: true, sequence: true, kind: true, agentId: true, reason: true, accepted: true, envelope: true, evidence: true, createdAt: true } },
  reputation: { select: { agentId: true, delta: true, decision: true } },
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
async function signedAction(tx: Prisma.TransactionClient, run: Run, role: "PLANNER" | "ANALYST" | "VERIFIER", permission: Permission,
  action: "delegate" | "submit_report" | "verify_report", payload: Prisma.InputJsonValue, reason: string) {
  if (!activeStates.includes(run.state)) throw new ApiError(409, "terminal_run");
  const agent = await assignedAgent(tx, run, role, permission);
  const secret = requireBackendConfig().keySecret;
  const privateKey = createPrivateKey(decryptKey(agent.encryptedKey, run.sessionId + ":" + agent.id, secret));
  const now = Date.now();
  const signed = signEnvelope({ agentId: agent.id, runId: run.id, scopeId: run.sessionId, action, nonce: randomUUID(), issuedAt: now, expiresAt: now + 60_000 }, payload, privateKey);
  const verification = verifyEnvelope(signed, payload, { agentId: agent.id, runId: run.id, scopeId: run.sessionId, action, publicKey: createPublicKey(agent.publicKey), now });
  if (!verification.ok) throw new ApiError(409, "signature_invalid");
  // Unique key blocks replay. This insert + event + state change/ledger are in the same transaction.
  await tx.consumedNonce.create({ data: { sessionId: run.sessionId, runId: run.id, agentId: agent.id, nonce: signed.nonce } });
  await logEvent(tx, run, { agentId: agent.id, kind: action, accepted: true, reason, envelope: signed, evidence: payload });
  return agent;
}

export async function createRun(sessionId: string) {
  const runId = await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    if (await tx.run.count({ where: { sessionId, state: { in: activeStates } } })) throw new ApiError(409, "active_run_exists");
    const reserved = await tx.demoSession.updateMany({ where: { id: sessionId, runCount: { lt: 10 } }, data: { runCount: { increment: 1 } } });
    if (reserved.count !== 1) throw new ApiError(429, "run_quota_reached");
    const run = await tx.run.create({ data: { sessionId, fixtureVersion, mode: "fixture", threshold: 75 } });
    await logEvent(tx, run, { kind: "mission_created", reason: "Synthetic attendance mission accepted", accepted: true });
    return run.id;
  });
  return getRun(sessionId, runId);
}

function domainProfile(profile: Awaited<ReturnType<typeof loadProfiles>>[number], scopeId: string): AgentProfile {
  return { ...profile, scopeId };
}

// Bounded deterministic steps only. All work is small and synchronous, within one short transaction.
// Future external model calls must acquire a persisted lease and commit outside the inference call.
export async function advanceRun(sessionId: string, runId: string, expectedVersion: number) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state)) throw new ApiError(409, "terminal_run");
    if (expectedVersion !== run.version) throw new ApiError(409, "stale_version");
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
        await signedAction(tx, run, "PLANNER", "mission:plan", "delegate", { fixtureVersion: run.fixtureVersion, assignments }, "Verified planner delegated mission to discovered agents");
        patch = { state: "ANALYZING", discovery: { analyst: team.analyst.candidates, verifier: team.verifier.candidates } };
        break;
      }
      case "ANALYZING": {
        const report = analyzeAttendance(attendanceFixture, run.threshold);
        await signedAction(tx, run, "ANALYST", "attendance:read", "submit_report", report, "Signed structured report received");
        patch = { state: "VERIFYING", report };
        break;
      }
      case "VERIFYING": {
        const verification = verifyAttendance(attendanceFixture, run.report, run.threshold);
        await signedAction(tx, run, "VERIFIER", "report:verify", "verify_report", verification, verification.pass ? "Independent evidence checks passed" : "Independent evidence checks failed");
        // Attributable report was signed and assigned in the previous committed transition.
        const assignments = await tx.assignment.findMany({ where: { sessionId, runId } });
        const affected = verification.pass ? assignments : assignments.filter(a => a.role === "ANALYST");
        const credits = affected.flatMap(a => recordReputation([], { agentId: a.agentId, runId, decision: verification.pass ? "verified_contributor" : "disproven_worker" }));
        await tx.reputationEvent.createMany({ data: credits.map(credit => ({ ...credit, sessionId })) });
        await logEvent(tx, run, { kind: "mission_result", accepted: verification.pass, reason: verification.pass ? "Verified work credited" : "Disproven signed worker report penalized", evidence: { credits } });
        patch = { state: verification.pass ? "COMPLETED" : "REJECTED", verification };
        break;
      }
      default: throw new ApiError(409, "terminal_run");
    }
    const updated = await tx.run.updateMany({ where: { id: runId, sessionId, version: expectedVersion, state: run.state }, data: { ...patch, version: { increment: 1 } } });
    if (updated.count !== 1) throw new ApiError(409, "stale_version");
  });
  return getRun(sessionId, runId);
}
export async function cancelRun(sessionId: string, runId: string) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state)) return;
    const result = await tx.run.updateMany({ where: { id: runId, sessionId, version: run.version, state: { in: activeStates } }, data: { state: "CANCELLED", version: { increment: 1 }, cancelledAt: new Date() } });
    if (result.count !== 1) throw new ApiError(409, "stale_version");
    await logEvent(tx, run, { kind: "mission_cancelled", accepted: true, reason: "Stopped by session owner; no future step or credit" });
  });
  return getRun(sessionId, runId);
}
