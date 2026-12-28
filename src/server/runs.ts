import "server-only";
import { createHash, createPublicKey, createPrivateKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Agent, Prisma, Run, RunState } from "../generated/prisma/client";
import { db } from "./db";
import { ApiError, requireBackendConfig } from "./config";
import { lockActiveSession } from "./sessions";
import { decryptKey, encryptKey } from "@/domain/session-security";
import {
  ALL_CAPABILITIES,
  ALL_PERMISSIONS,
  AGENT_ACCENTS,
  discover,
  discoverTeam,
  discoverMissionTeam,
  type AgentProfile,
  type Capability,
  type Permission,
} from "@/domain/discovery";
import { analyzeAttendance, verifyAttendance, type AttendanceRow } from "@/domain/attendance";
import { fingerprint, signEnvelope, verifyEnvelope } from "@/domain/signatures";
import { recordReputation, reviewEligibility, score, type ReputationEvent } from "@/domain/reputation";
import { attendanceFixture, fixtureVersion } from "@/fixtures/attendance";
import { orbitTemplate } from "@/fixtures/agents";
import { customerDatasetVersion, sourceRows as getSourceRows } from "@/domain/product";
import { missionInputSchema, type MissionInput, type AttackEvidence } from "@/domain/mission";
import { liveConfig, requestGroqReport, type LiveConfig, type LiveResult } from "@/domain/groq-client";
import {
  generalMissionInputSchema,
  executionBudgets,
  planMissionObjective,
  executeDeterministicMission,
  runDeterministicTool,
  verifyMissionArtifact,
  answerMissionArtifact,
  type GeneralMissionInput,
  type MissionPlan,
  type MissionArtifact,
  type ToolName,
} from "@/domain/mission-engine";
import { missionDocumentSchema, type MissionDocument } from "@/domain/document-parser";
import { runGroqToolLoop, type SupportedGroqModel } from "@/domain/groq-tools";
import { resolveEffectiveGroq } from "./provider-keys";
import { executeAuthorizedConnectionRead } from "./connections";
import { publicEndpoint } from "@/domain/customer-connectors";
import { detectRequestedProviders } from "@/domain/mission-engine";
import { invokeExternalAgent } from "./external-agent";
import { answerVerifiedReport } from "@/domain/customer-tools";

export const GENERAL_MISSION_VERSION = "mission-v1";
const activeStates: RunState[] = ["QUEUED", "DISCOVERING", "ANALYZING", "VERIFYING"];
const capabilitySchema = z.array(z.enum(ALL_CAPABILITIES as unknown as [Capability, ...Capability[]]));
const permissionSchema = z.array(z.enum(ALL_PERMISSIONS as unknown as [Permission, ...Permission[]]));
type AgentWithLedger = Agent & {
  reputation: { agentId: string; runId: string; delta: number; decision: string }[];
  networkDelegations?: { reputationDelta: number; status: string }[];
};

function publicProfile(agent: AgentWithLedger) {
  const ledger = agent.reputation.map((event): ReputationEvent => {
    if (event.delta === 5 && event.decision === "verified_contributor") return { ...event, delta: 5, decision: "verified_contributor" };
    if (event.delta === -15 && event.decision === "disproven_worker") return { ...event, delta: -15, decision: "disproven_worker" };
    throw new Error("Invalid persisted ledger");
  });
  const networkBonus = (agent.networkDelegations ?? []).reduce((sum, d) => sum + d.reputationDelta, 0);
  const networkVerified = (agent.networkDelegations ?? []).filter(d => d.status === "completed").length;
  return {
    id: agent.id,
    slug: agent.slug,
    name: agent.name,
    ownerLabel: agent.ownerLabel,
    roleTitle: agent.roleTitle ?? null,
    accentColor: agent.accentColor ?? AGENT_ACCENTS[agent.slug] ?? "#E85D32",
    description: agent.description ?? null,
    isCustom: agent.isCustom,
    visibility: (agent.visibility === "network" ? "network" : "private") as "private" | "network",
    model: agent.model ?? null,
    instructions: agent.instructions ?? null,
    externalEndpoint: agent.externalEndpoint ?? null,
    hasExternalAuth: agent.hasExternalAuth,
    isExternal: Boolean(agent.externalEndpoint),
    verifiedWorkCount: ledger.filter(e => e.decision === "verified_contributor").length + networkVerified,
    capabilities: capabilitySchema.parse(agent.capabilities),
    permissions: permissionSchema.parse(agent.permissions),
    enabled: agent.enabled,
    socialEnabled: (agent as { socialEnabled?: boolean }).socialEnabled ?? true,
    reputation: Math.max(0, Math.min(100, score(ledger, agent.id) + networkBonus)),
    fingerprint: fingerprint(createPublicKey(agent.publicKey)),
  };
}

export async function listNetworkAgents(viewerSessionId: string) {
  // Strictly read-only public profiles of explicitly shared agents across OTHER accounts.
  // NEVER leaks private keys, auth tokens, sessionIds, or private workspace documents.
  const shared = await db().agent.findMany({
    where: { visibility: "network", enabled: true, sessionId: { not: viewerSessionId } },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      reputation: { select: { agentId: true, runId: true, delta: true, decision: true } },
      networkDelegations: { select: { reputationDelta: true, status: true } },
    },
  });
  return shared.map(agent => {
    const base = publicProfile(agent);
    return {
      id: base.id,
      slug: base.slug,
      name: base.name,
      ownerLabel: base.ownerLabel,
      roleTitle: base.roleTitle,
      accentColor: base.accentColor,
      description: base.description,
      visibility: "network" as const,
      model: base.model,
      isExternal: base.isExternal,
      capabilities: base.capabilities,
      permissions: base.permissions,
      enabled: base.enabled,
      reputation: base.reputation,
      verifiedWorkCount: base.verifiedWorkCount,
      fingerprint: base.fingerprint,
      isOwn: false,
    };
  });
}

async function loadProfiles(tx: Prisma.TransactionClient, sessionId: string) {
  const agents = await tx.agent.findMany({
    where: { sessionId },
    orderBy: [{ isCustom: "asc" }, { slug: "asc" }],
    include: {
      reputation: { select: { agentId: true, runId: true, delta: true, decision: true } },
      networkDelegations: { select: { reputationDelta: true, status: true } },
    },
  });
  return agents.map(agent => publicProfile(agent));
}

export async function listAgents(sessionId: string) {
  // Only safe fields mapped by publicProfile reach the client. Encrypted keys never leave the DAL.
  return db().$transaction(tx => loadProfiles(tx, sessionId));
}

export const createAgentInputSchema = z.object({
  name: z.string().trim().min(2).max(48),
  roleTitle: z.string().trim().min(2).max(48).default("Custom Specialist"),
  description: z.string().trim().max(240).default(""),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#47B5B8"),
  visibility: z.enum(["private", "network"]).default("private"),
  model: z.string().trim().min(2).max(64).optional(),
  instructions: z.string().trim().max(1000).optional(),
  externalEndpoint: z.string().trim().max(700).optional(),
  externalAuthToken: z.string().regex(/^[\x21-\x7e]{1,512}$/).optional(),
  capabilities: z.array(z.enum(ALL_CAPABILITIES as unknown as [Capability, ...Capability[]])).min(1).max(6),
  permissions: z.array(z.enum(ALL_PERMISSIONS as unknown as [Permission, ...Permission[]])).min(1).max(6),
}).strict();

export const updateAgentInputSchema = z.object({
  name: z.string().trim().min(2).max(48).optional(),
  roleTitle: z.string().trim().min(2).max(48).optional(),
  description: z.string().trim().max(240).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  visibility: z.enum(["private", "network"]).optional(),
  model: z.string().trim().min(2).max(64).nullable().optional(),
  instructions: z.string().trim().max(1000).nullable().optional(),
  externalEndpoint: z.string().trim().max(700).nullable().optional(),
  externalAuthToken: z.string().regex(/^[\x21-\x7e]{1,512}$/).nullable().optional(),
  capabilities: z.array(z.enum(ALL_CAPABILITIES as unknown as [Capability, ...Capability[]])).min(1).max(6).optional(),
  permissions: z.array(z.enum(ALL_PERMISSIONS as unknown as [Permission, ...Permission[]])).min(1).max(6).optional(),
  enabled: z.boolean().optional(),
  socialEnabled: z.boolean().optional(),
}).strict();

export async function createCustomAgent(sessionId: string, raw: z.infer<typeof createAgentInputSchema>) {
  const input = createAgentInputSchema.parse(raw);
  let validatedExternal: string | null = null;
  if (input.externalEndpoint) {
    const parsed = publicEndpoint(input.externalEndpoint);
    if (!parsed) throw new ApiError(400, "invalid_public_https_endpoint");
    validatedExternal = parsed.href;
  }
  const config = requireBackendConfig();
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const count = await tx.agent.count({ where: { sessionId } });
    if (count >= 20) throw new ApiError(429, "agent_limit_reached");
    const agentId = randomUUID();
    const pair = generateKeyPairSync("ed25519");
    const slugBase = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 18) || "agent";
    const slug = `${slugBase}-${agentId.slice(0, 6)}`;
    const encryptedAuthToken = input.externalAuthToken
      ? encryptKey(input.externalAuthToken, `ext-agent:${sessionId}:${agentId}`, config.keySecret)
      : null;
    await tx.agent.create({
      data: {
        id: agentId,
        sessionId,
        slug,
        name: input.name,
        ownerLabel: "Workspace User",
        roleTitle: input.roleTitle,
        description: input.description,
        accentColor: input.accentColor,
        visibility: input.visibility,
        model: input.model ?? null,
        instructions: input.instructions ?? null,
        externalEndpoint: validatedExternal,
        encryptedAuthToken,
        hasExternalAuth: !!encryptedAuthToken,
        isCustom: true,
        capabilities: [...new Set(input.capabilities)],
        permissions: [...new Set(input.permissions)],
        enabled: true,
        publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
        encryptedKey: encryptKey(pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), sessionId + ":" + agentId, config.keySecret),
      },
    });
  });
  return listAgents(sessionId);
}

export async function provisionOrbitAgent(sessionId: string) {
  const config = requireBackendConfig();
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const exists = await tx.agent.findFirst({ where: { sessionId, slug: orbitTemplate.slug }, select: { id: true } });
    if (exists) return;
    const agentId = randomUUID();
    const pair = generateKeyPairSync("ed25519");
    await tx.agent.create({
      data: {
        id: agentId,
        sessionId,
        slug: orbitTemplate.slug,
        name: orbitTemplate.name,
        ownerLabel: orbitTemplate.ownerLabel,
        roleTitle: orbitTemplate.roleTitle,
        description: orbitTemplate.description,
        accentColor: orbitTemplate.accentColor,
        isCustom: true,
        capabilities: [...orbitTemplate.capabilities],
        permissions: [...orbitTemplate.permissions],
        enabled: true,
        publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
        encryptedKey: encryptKey(pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), sessionId + ":" + agentId, config.keySecret),
      },
    });
  });
  return listAgents(sessionId);
}

export async function updateCustomAgent(sessionId: string, agentId: string, raw: z.infer<typeof updateAgentInputSchema>) {
  const input = updateAgentInputSchema.parse(raw);
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    if (await tx.run.count({ where: { sessionId, state: { in: activeStates } } })) throw new ApiError(409, "active_run_exists");
    const existing = await tx.agent.findFirst({ where: { id: agentId, sessionId } });
    if (!existing) throw new ApiError(404, "agent_not_found");
    if (!existing.isCustom && (input.name || input.capabilities || input.permissions)) {
      throw new ApiError(403, "core_agent_profile_locked");
    }
    const config = requireBackendConfig();
    let validatedExternal: string | null | undefined;
    if (input.externalEndpoint === null) validatedExternal = null;
    else if (input.externalEndpoint !== undefined) {
      const parsed = publicEndpoint(input.externalEndpoint);
      if (!parsed) throw new ApiError(400, "invalid_public_https_endpoint");
      validatedExternal = parsed.href;
    }
    await tx.agent.update({
      where: { id: agentId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.roleTitle !== undefined ? { roleTitle: input.roleTitle } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.accentColor !== undefined ? { accentColor: input.accentColor } : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
        ...(input.model !== undefined ? { model: input.model } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
        ...(validatedExternal !== undefined ? { externalEndpoint: validatedExternal } : {}),
        ...(input.externalAuthToken === null
          ? { encryptedAuthToken: null, hasExternalAuth: false }
          : input.externalAuthToken !== undefined
            ? { encryptedAuthToken: encryptKey(input.externalAuthToken, `ext-agent:${sessionId}:${agentId}`, config.keySecret), hasExternalAuth: true }
            : {}),
        ...(input.capabilities !== undefined ? { capabilities: [...new Set(input.capabilities)] } : {}),
        ...(input.permissions !== undefined ? { permissions: [...new Set(input.permissions)] } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.socialEnabled !== undefined ? { socialEnabled: input.socialEnabled } : {}),
      },
    });
  });
  return listAgents(sessionId);
}

export async function listRuns(sessionId: string) {
  return db().run.findMany({
    where: { sessionId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      state: true,
      version: true,
      mode: true,
      scenario: true,
      fixtureVersion: true,
      missionType: true,
      objective: true,
      executionMode: true,
      approvalRequired: true,
      approvalState: true,
      pausedAt: true,
      depth: true,
      reviewedAt: true,
      threshold: true,
      createdAt: true,
      cancelledAt: true,
    },
  });
}

const detailSelect = {
  id: true,
  state: true,
  version: true,
  fixtureVersion: true,
  sourceRows: true,
  sourceDigest: true,
  objective: true,
  missionType: true,
  missionInput: true,
  missionPlan: true,
  artifact: true,
  traceId: true,
  executionMode: true,
  approvalRequired: true,
  approvalState: true,
  pausedAt: true,
  tokenUsage: true,
  mode: true,
  scenario: true,
  depth: true,
  reviewedAt: true,
  liveAttempts: true,
  threshold: true,
  report: true,
  verification: true,
  discovery: true,
  createdAt: true,
  cancelledAt: true,
  assignments: { select: { role: true, reason: true, agentId: true, agent: { select: { name: true, slug: true, accentColor: true, roleTitle: true } } } },
  events: { orderBy: { sequence: "asc" as const }, select: { id: true, sequence: true, kind: true, agentId: true, reason: true, accepted: true, envelope: true, evidence: true, createdAt: true } },
  reputation: { select: { agentId: true, delta: true, decision: true } },
  reviews: { select: { authorId: true, targetId: true, rating: true } },
  qaEntries: { orderBy: { createdAt: "asc" as const }, select: { id: true, question: true, answer: true, source: true, grounded: true, mode: true, createdAt: true } },
} satisfies Prisma.RunSelect;

export async function getRun(sessionId: string, runId: string) {
  const run = await db().run.findFirst({ where: { id: runId, sessionId }, select: detailSelect });
  if (!run) throw new ApiError(404, "run_not_found");
  const networkDelegations = await db().networkDelegation.findMany({
    where: { callerSessionId: sessionId, runId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      targetAgentId: true,
      role: true,
      status: true,
      reputationDelta: true,
      decision: true,
      payloadDigest: true,
      signatureValid: true,
      createdAt: true,
      targetAgent: { select: { name: true, slug: true, accentColor: true, roleTitle: true, ownerLabel: true } },
    },
  });
  return { ...run, networkDelegations };
}

type Event = { kind: string; reason: string; accepted: boolean; agentId?: string; evidence?: Prisma.InputJsonValue; envelope?: Prisma.InputJsonValue };
async function logEvent(tx: Prisma.TransactionClient, run: Pick<Run, "id" | "sessionId">, event: Event) {
  const sequence = await tx.actionEvent.count({ where: { sessionId: run.sessionId, runId: run.id } }) + 1;
  await tx.actionEvent.create({ data: { ...event, sessionId: run.sessionId, runId: run.id, sequence, reason: event.reason.slice(0, 200) } });
}

async function assignedAgent(tx: Prisma.TransactionClient, run: Run, role: "PLANNER" | "ANALYST" | "VERIFIER", permission?: Permission) {
  const assignment = await tx.assignment.findFirst({ where: { sessionId: run.sessionId, runId: run.id, role }, include: { agent: true } });
  if (!assignment?.agent.enabled) throw new ApiError(409, "assigned_agent_ineligible");
  if (permission && !permissionSchema.parse(assignment.agent.permissions).includes(permission)) throw new ApiError(409, "assigned_agent_ineligible");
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
async function acceptEnvelope(
  tx: Prisma.TransactionClient,
  run: Run,
  expected: Agent,
  action: SignedAction,
  payload: Prisma.InputJsonValue,
  signed: SignedEnvelope,
  kind: string,
  reason: string,
) {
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

async function signedAction(
  tx: Prisma.TransactionClient,
  run: Run,
  role: "PLANNER" | "ANALYST" | "VERIFIER",
  permission: Permission | undefined,
  action: Exclude<SignedAction, "review">,
  payload: Prisma.InputJsonValue,
  reason: string,
) {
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
    existing.push(await tx.agent.create({
      data: {
        id,
        sessionId,
        slug,
        name,
        ownerLabel: "Synthetic attack owner",
        roleTitle: "Attack Probe Identity",
        accentColor: "#8C939A",
        capabilities: [],
        permissions: [],
        enabled: true,
        publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
        encryptedKey: encryptKey(pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), sessionId + ":" + id, requireBackendConfig().keySecret),
      },
    }));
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
  const decision = reviewEligibility({
    authorId: author.id,
    targetId: target.id,
    authorOwner: author.ownerLabel,
    targetOwner: target.ownerLabel,
    verified: run.state === "COMPLETED" && run.verification !== null && typeof run.verification === "object" && "pass" in run.verification && run.verification.pass === true,
    contributors: credits.map(credit => credit.agentId),
    existing: !!existing,
  });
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
    { label: "Forged identity rejected by registered public key", pass: !forged.ok && forged.reason === "bad_signature" },
    { label: "Genuine signature verified once", pass: first.ok },
    { label: "Duplicate nonce blocked in database", pass: !replay.ok && replay.reason === "replay" },
    { label: "No reputation change or report publication", pass: unchanged && run.report === null },
  ]);
}

async function fakeReviewProbe(tx: Prisma.TransactionClient, run: Run) {
  const before = await loadProfiles(tx, run.sessionId);
  const actors = await tx.agent.findMany({ where: { sessionId: run.sessionId, slug: { in: ["sybil-a", "sybil-b"] } }, orderBy: { slug: "asc" } });
  const target = await assignedAgent(tx, run, "ANALYST", "attendance:read");
  const reviews = [];
  for (const actor of actors) reviews.push(await signedReview(tx, run, actor, target, 5));
  const self = await signedReview(tx, run, target, target, 5);
  const sameOwner = actors.length === 2 ? await signedReview(tx, run, actors[0], actors[1], 5) : null;
  const count = await tx.review.count({ where: { sessionId: run.sessionId, runId: run.id } });
  const unchanged = (await loadProfiles(tx, run.sessionId)).every(agent => before.find(old => old.id === agent.id)?.reputation === agent.reputation);
  return attackResult(tx, run, "fake-reviews", before, [
    { label: "Two authenticated unearned reviews rejected", pass: reviews.length === 2 && reviews.every(result => !result.ok && result.reason === "unverified_run") },
    { label: "Self review rejected", pass: !self.ok && self.reason === "self_review" },
    { label: "Same-owner review rejected", pass: !!sameOwner && !sameOwner.ok && sameOwner.reason === "same_owner" },
    { label: "Zero review records created and scores unchanged", pass: count === 0 && unchanged },
  ]);
}

function digestRows(rows: readonly AttendanceRow[]) {
  return createHash("sha256").update(JSON.stringify(rows.map(row => [row.id, row.attended, row.eligible]))).digest("hex");
}

function runRows(run: Run) {
  const rows = getSourceRows(run, attendanceFixture, fixtureVersion);
  if (run.fixtureVersion === customerDatasetVersion && digestRows(rows) !== run.sourceDigest) throw new ApiError(409, "source_integrity_failed");
  return rows;
}

// =============================================================================
// Create attendance / Attack Lab mission (100% backward compatible)
// =============================================================================
export async function createRun(sessionId: string, options: MissionInput = missionInputSchema.parse({})) {
  const { scenario, mode, threshold, depth, sourceRows } = missionInputSchema.parse(options);
  if (mode === "live" && !(await resolveEffectiveGroq(sessionId)) && !liveConfig(process.env)) {
    throw new ApiError(503, "live_not_enabled");
  }
  const runId = await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const account = await tx.demoAccount.findUnique({ where: { sessionId }, select: { kind: true } });
    const product = account?.kind === "product";
    if (product && scenario !== "normal") throw new ApiError(403, "security_tests_in_demo_only");
    if (product && !sourceRows) throw new ApiError(400, "customer_data_required");
    if (!product && sourceRows) throw new ApiError(403, "customer_account_required");
    if (await tx.run.count({ where: { sessionId, state: { in: activeStates } } })) throw new ApiError(409, "active_run_exists");
    if (mode === "live" && await tx.run.count({ where: { sessionId, mode: "live", ...(product ? { createdAt: { gte: new Date(Date.now() - 86400000) } } : {}) } }) >= 3) {
      throw new ApiError(429, "live_quota_reached");
    }
    if (product) {
      if (await tx.run.count({ where: { sessionId, createdAt: { gte: new Date(Date.now() - 86400000) } } }) >= 20 || await tx.run.count({ where: { sessionId } }) >= 200) {
        throw new ApiError(429, "run_quota_reached");
      }
    } else {
      const reserved = await tx.demoSession.updateMany({ where: { id: sessionId, runCount: { lt: 10 } }, data: { runCount: { increment: 1 } } });
      if (reserved.count !== 1) throw new ApiError(429, "run_quota_reached");
    }
    if (scenario === "impersonation" || scenario === "fake-reviews") await ensureAttackActors(tx, sessionId);
    const run = await tx.run.create({
      data: {
        sessionId,
        fixtureVersion: sourceRows ? customerDatasetVersion : fixtureVersion,
        missionType: "attendance",
        objective: scenario === "normal" ? `Analyze attendance records below ${threshold}% threshold` : `Security scenario: ${scenario}`,
        traceId: randomUUID(),
        executionMode: depth === "thorough" ? "thorough" : "balanced",
        mode,
        scenario,
        threshold,
        depth,
        ...(sourceRows ? { sourceRows, sourceDigest: digestRows(sourceRows) } : {}),
      },
    });
    await logEvent(tx, run, {
      kind: "mission_created",
      reason: scenario === "normal" ? (sourceRows ? "Customer attendance snapshot accepted" : "Synthetic attendance mission accepted") : "Isolated security scenario accepted",
      accepted: true,
      evidence: { scenario, mode, threshold, depth, source: run.fixtureVersion, ...(run.sourceDigest ? { sourceDigest: run.sourceDigest } : {}) },
    });
    return run.id;
  });
  return getRun(sessionId, runId);
}

// =============================================================================
// Create general-purpose mission (domain-independent!)
// =============================================================================
export async function createGeneralMission(sessionId: string, raw: GeneralMissionInput) {
  let input = generalMissionInputSchema.parse(raw);
  // Auto-discover explicitly authorized connected sources when an objective names one (e.g. "analyze my Notion books page").
  if (input.connectionIds.length === 0) {
    const requested = detectRequestedProviders(input.objective);
    if (requested.length > 0) {
      const matched = await db().connection.findMany({
        where: { sessionId, provider: { in: requested }, enabled: true, authorizedForMissions: true },
        select: { id: true, provider: true },
      });
      if (matched.length === 0) {
        throw new ApiError(400, `missing_connector_${requested[0]}`);
      }
      input = { ...input, connectionIds: matched.slice(0, 3).map(m => m.id) };
      if (input.mode === "fixture") {
        const hasGroq = !!(await resolveEffectiveGroq(sessionId));
        if (hasGroq && input.externalConsent) input = { ...input, mode: "live" };
      }
    }
  }
  const planned = planMissionObjective({
    objective: input.objective,
    missionType: input.missionType,
    deliverableFormat: input.deliverableFormat,
    documents: input.documents,
    connectionIds: input.connectionIds,
    mode: input.mode,
    approvalRequired: input.approvalRequired,
  });
  if (!planned.ok) {
    throw new ApiError(400, planned.reason);
  }
  const plan = planned.plan;
  const budget = executionBudgets[input.executionMode];
  const depth = input.depth ?? budget.verificationDepth;

  if (input.mode === "live") {
    const groq = await resolveEffectiveGroq(sessionId);
    if (!groq) throw new ApiError(503, "live_not_enabled");
    if (!input.externalConsent) throw new ApiError(400, "external_consent_required");
  }

  const runId = await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const account = await tx.demoAccount.findUnique({ where: { sessionId }, select: { kind: true } });
    const product = account?.kind === "product";
    if (await tx.run.count({ where: { sessionId, state: { in: activeStates } } })) throw new ApiError(409, "active_run_exists");

    if (input.connectionIds.length > 0) {
      const conns = await tx.connection.findMany({
        where: { id: { in: input.connectionIds }, sessionId, enabled: true, authorizedForMissions: true },
        select: { id: true },
      });
      if (conns.length !== input.connectionIds.length) {
        throw new ApiError(403, "connection_not_authorized");
      }
    }
    if (input.networkAgentIds && input.networkAgentIds.length > 0) {
      const sharedTargets = await tx.agent.findMany({
        where: { id: { in: input.networkAgentIds }, visibility: "network", enabled: true, sessionId: { not: sessionId } },
        select: { id: true },
      });
      if (sharedTargets.length !== input.networkAgentIds.length) {
        throw new ApiError(403, "network_agent_not_shared");
      }
    }

    if (product) {
      if (input.mode === "live" && await tx.run.count({ where: { sessionId, mode: "live", createdAt: { gte: new Date(Date.now() - 86400000) } } }) >= 10) {
        throw new ApiError(429, "live_quota_reached");
      }
      if (await tx.run.count({ where: { sessionId, createdAt: { gte: new Date(Date.now() - 86400000) } } }) >= 30 || await tx.run.count({ where: { sessionId } }) >= 200) {
        throw new ApiError(429, "run_quota_reached");
      }
    } else {
      const reserved = await tx.demoSession.updateMany({ where: { id: sessionId, runCount: { lt: 10 } }, data: { runCount: { increment: 1 } } });
      if (reserved.count !== 1) throw new ApiError(429, "run_quota_reached");
    }

    const traceId = randomUUID();
    const run = await tx.run.create({
      data: {
        sessionId,
        fixtureVersion: GENERAL_MISSION_VERSION,
        objective: input.objective,
        missionType: plan.missionType,
        missionInput: input as unknown as Prisma.InputJsonValue,
        missionPlan: plan as unknown as Prisma.InputJsonValue,
        traceId,
        executionMode: input.executionMode,
        approvalRequired: plan.approvalRequired,
        approvalState: plan.approvalRequired ? "pending" : null,
        mode: input.mode,
        scenario: "normal",
        threshold: input.threshold ?? 75,
        depth,
      },
    });
    await logEvent(tx, run, {
      kind: "mission_created",
      reason: `Mission planned (${plan.missionType}) · ${plan.allowedTools.length} tool(s) authorized`,
      accepted: true,
      evidence: {
        traceId,
        missionType: plan.missionType,
        executionMode: input.executionMode,
        mode: input.mode,
        inputDigest: plan.inputDigest,
        approvalRequired: plan.approvalRequired,
        documents: input.documents.map(d => ({ name: d.name, kind: d.kind, rows: d.rows?.length ?? 0 })),
        connections: input.connectionIds.length,
      },
    });
    return run.id;
  });
  return getRun(sessionId, runId);
}

function domainProfile(profile: Awaited<ReturnType<typeof loadProfiles>>[number], scopeId: string): AgentProfile {
  return { ...profile, scopeId };
}

type LegacyLease = { kind: "legacy"; id: string; version: number; threshold: number; config: LiveConfig; rows: AttendanceRow[] };
type GeneralLease = {
  kind: "general";
  id: string;
  version: number;
  apiKey: string;
  model: SupportedGroqModel;
  plan: MissionPlan;
  input: GeneralMissionInput;
  documents: MissionDocument[];
};
type AnyLease = LegacyLease | GeneralLease;

async function acquireLiveLease(tx: Prisma.TransactionClient, run: Run): Promise<LegacyLease | null> {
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
    WHERE "QuotaWindow"."counter" < 24 RETURNING "counter"`;
  if (!quota.length) {
    await logEvent(tx, run, { kind: "provider_failure", accepted: false, reason: "Global hourly inference limit reached" });
    await tx.run.update({ where: { id: run.id }, data: { state: "FAILED", version: { increment: 1 } } });
    return null;
  }
  const id = randomUUID();
  await tx.run.update({ where: { id: run.id }, data: { leaseId: id, leaseUntil: new Date(Date.now() + 30_000), liveAttempts: 1, version: { increment: 1 } } });
  await logEvent(tx, run, { kind: "inference_started", accepted: true, reason: "Bounded live analyst inference reserved", evidence: { model: config.model, attempt: 1 } });
  return { kind: "legacy", id, threshold: run.threshold, version: run.version + 1, config, rows: runRows(run) };
}

function digestDocuments(docs: readonly MissionDocument[]): string {
  return createHash("sha256")
    .update(JSON.stringify(docs.map(d => ({ id: d.id, name: d.name, kind: d.kind, byteSize: d.byteSize, text: d.text ?? "", rows: d.rows ?? [] }))))
    .digest("hex");
}

async function finishLiveLegacy(sessionId: string, runId: string, lease: LegacyLease, result: LiveResult) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    // Pause, cancel, version change, or lease revocation wins — discard late model output.
    if (!run || run.state !== "ANALYZING" || run.pausedAt !== null || run.version !== lease.version || run.leaseId !== lease.id) return;
    const expired = !run.leaseUntil || run.leaseUntil <= new Date();
    if (expired || !result.ok) {
      await logEvent(tx, run, { kind: "provider_failure", accepted: false, reason: expired ? "Inference lease expired" : !result.ok ? result.reason : "provider_failure" });
      await tx.run.updateMany({ where: { id: run.id, version: lease.version, leaseId: lease.id }, data: { state: "FAILED", version: { increment: 1 }, leaseId: null, leaseUntil: null } });
      return;
    }
    await signedAction(tx, run, "ANALYST", "attendance:read", "submit_report", result.report, "Live Groq analyst returned signed structured report");
    await logEvent(tx, run, { kind: "inference_finished", accepted: true, reason: "Structured model output validated; independent verification pending", evidence: { model: result.model, durationMs: result.durationMs } });
    await tx.run.updateMany({ where: { id: run.id, version: lease.version, leaseId: lease.id }, data: { state: "VERIFYING", report: result.report, version: { increment: 1 }, leaseId: null, leaseUntil: null } });
  });
}

async function finishLiveGeneral(
  sessionId: string,
  runId: string,
  lease: GeneralLease,
  artifact: MissionArtifact | null,
  sourceSnapshots: readonly MissionDocument[],
  tokenUsage: Prisma.InputJsonValue | null,
  failureReason?: string,
) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    // Pause, cancel, version change, or cleared lease invalidates late inference output!
    if (!run || run.state !== "ANALYZING" || run.pausedAt !== null || run.version !== lease.version || run.leaseId !== lease.id) return;
    const expired = !run.leaseUntil || run.leaseUntil <= new Date();
    if (expired || !artifact) {
      await logEvent(tx, run, { kind: "provider_failure", accepted: false, reason: expired ? "Inference lease expired" : (failureReason ?? "provider_failure") });
      await tx.run.updateMany({
        where: { id: run.id, version: lease.version, leaseId: lease.id },
        data: { state: "FAILED", version: { increment: 1 }, leaseId: null, leaseUntil: null },
      });
      return;
    }
    const sourceSnapshotDigest = sourceSnapshots.length ? digestDocuments(sourceSnapshots) : undefined;
    const persistedArtifact: MissionArtifact = {
      ...artifact,
      ...(sourceSnapshotDigest ? { sourceSnapshotDigest } : {}),
    };
    await signedAction(
      tx,
      run,
      "ANALYST",
      lease.plan.specialistPermission,
      "submit_report",
      {
        inputDigest: lease.plan.inputDigest,
        missionType: persistedArtifact.missionType,
        summary: persistedArtifact.summary.slice(0, 400),
        toolCount: persistedArtifact.toolTrace.length,
        ...(sourceSnapshotDigest ? { sourceSnapshotDigest } : {}),
      },
      "Live Groq tool-calling specialist signed mission artifact (LLM prose marked unverified)",
    );
    await logEvent(tx, run, {
      kind: "inference_finished",
      accepted: true,
      reason: `Groq tool loop completed (${lease.model}); independent verification of deterministic facts pending`,
      evidence: { model: lease.model, usage: tokenUsage, sourceSnapshotCount: sourceSnapshots.length, proseStatus: persistedArtifact.llmSynthesis ? "unverified_prose" : "none" },
    });
    const updatedPlan = {
      ...lease.plan,
      ...(sourceSnapshots.length ? { sourceSnapshots, sourceSnapshotDigest } : {}),
      steps: lease.plan.steps.map(s => (s.id === "step-execute" || s.id === "step-fetch" ? { ...s, status: "completed" as const } : s)),
    };
    await tx.run.updateMany({
      where: { id: run.id, version: lease.version, leaseId: lease.id, pausedAt: null },
      data: {
        state: "VERIFYING",
        artifact: persistedArtifact as unknown as Prisma.InputJsonValue,
        missionPlan: updatedPlan as unknown as Prisma.InputJsonValue,
        ...(tokenUsage ? { tokenUsage } : {}),
        version: { increment: 1 },
        leaseId: null,
        leaseUntil: null,
      },
    });
  });
}

async function advanceGeneralStep(sessionId: string, run: Run, expectedVersion: number): Promise<GeneralLease | null> {
  const input = generalMissionInputSchema.parse(run.missionInput);
  const plan = run.missionPlan as unknown as MissionPlan;
  const documents = z.array(missionDocumentSchema).parse(input.documents);

  return db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const fresh = await tx.run.findFirst({ where: { id: run.id, sessionId } });
    if (!fresh) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(fresh.state)) throw new ApiError(409, "terminal_run");
    if (fresh.version !== expectedVersion) throw new ApiError(409, "stale_version");
    if (fresh.pausedAt) throw new ApiError(409, "run_paused");

    let patch: Prisma.RunUpdateManyMutationInput = {};

    switch (fresh.state) {
      case "QUEUED": {
        await logEvent(tx, fresh, { kind: "discovery_started", accepted: true, reason: `Discovering agents for ${plan.requiredCapabilities.join(", ")}` });
        patch = { state: "DISCOVERING" };
        break;
      }
      case "DISCOVERING": {
        const registry = (await loadProfiles(tx, sessionId)).map(p => domainProfile(p, sessionId));
        const team = discoverMissionTeam(registry, sessionId, plan.specialistCapability, plan.specialistPermission);
        if (!team.planner || !team.specialist.selected || !team.verifier.selected) {
          await logEvent(tx, fresh, {
            kind: "no_eligible_team",
            accepted: false,
            reason: `Missing eligible agent for capability ${plan.specialistCapability} / permission ${plan.specialistPermission}`,
          });
          patch = { state: "FAILED" };
          break;
        }
        const assignments = [
          { agentId: team.planner.id, role: "PLANNER" as const, reason: "Eligible planner capability & mission:plan permission" },
          { agentId: team.specialist.selected.id, role: "ANALYST" as const, reason: `Highest-ranked eligible specialist for ${plan.specialistCapability} (${plan.specialistPermission})` },
          { agentId: team.verifier.selected.id, role: "VERIFIER" as const, reason: "Independent eligible verifier with report:verify permission" },
        ];
        await tx.assignment.createMany({ data: assignments.map(a => ({ ...a, sessionId, runId: fresh.id })) });
        await signedAction(
          tx,
          fresh,
          "PLANNER",
          "mission:plan",
          "delegate",
          { inputDigest: plan.inputDigest, missionType: plan.missionType, allowedTools: plan.allowedTools, assignments },
          "Planner signed bounded delegation envelope",
        );
        const updatedPlan: MissionPlan = {
          ...plan,
          steps: plan.steps.map(s => (s.id === "step-discover" ? { ...s, status: "completed" as const } : s)),
        };
        // Record explicitly authorized cross-account network partner delegations (sanitized digest only, zero private docs!)
        const requestedNetworkIds = input.networkAgentIds ?? [];
        if (requestedNetworkIds.length > 0) {
          const sharedAgents = await tx.agent.findMany({
            where: { id: { in: requestedNetworkIds }, visibility: "network", enabled: true, sessionId: { not: sessionId } },
            select: { id: true, sessionId: true, name: true },
          });
          if (sharedAgents.length > 0) {
            await tx.networkDelegation.createMany({
              data: sharedAgents.map(sa => ({
                runId: fresh.id,
                callerSessionId: sessionId,
                targetAgentId: sa.id,
                targetSessionId: sa.sessionId,
                role: "CONSULTANT",
                status: "pending",
                reputationDelta: 0,
                decision: "pending",
                payloadDigest: plan.inputDigest,
                signatureValid: true,
              })),
              skipDuplicates: true,
            });
            await logEvent(tx, fresh, {
              kind: "network_delegation",
              accepted: true,
              reason: `Signed sanitized objective delegated to ${sharedAgents.map(s => s.name).join(", ")} (no private workspace files shared)`,
              evidence: { targets: sharedAgents.map(s => ({ id: s.id, name: s.name })), payloadDigest: plan.inputDigest },
            });
          }
        }
        patch = {
          state: "ANALYZING",
          missionPlan: updatedPlan as unknown as Prisma.InputJsonValue,
          discovery: {
            planner: team.plannerCandidates,
            analyst: team.specialist.candidates,
            verifier: team.verifier.candidates,
            ...(requestedNetworkIds.length ? { networkAgentIds: requestedNetworkIds } : {}),
          },
        };
        break;
      }
      case "ANALYZING": {
        if (fresh.approvalRequired && fresh.approvalState === "pending") {
          throw new ApiError(409, "approval_required");
        }
        if (fresh.mode === "live") {
          if (fresh.leaseId && fresh.leaseUntil && fresh.leaseUntil > new Date()) throw new ApiError(409, "run_busy");
          if (fresh.leaseId && (!fresh.leaseUntil || fresh.leaseUntil <= new Date())) {
            // Expired lease MUST fail cleanly instead of silently issuing duplicate live requests.
            await logEvent(tx, fresh, { kind: "provider_failure", accepted: false, reason: "Execution lease expired; no automatic duplicate request" });
            await tx.run.update({ where: { id: fresh.id }, data: { state: "FAILED", version: { increment: 1 }, leaseId: null, leaseUntil: null } });
            return null;
          }
          // Pass transaction client `tx` to avoid pool deadlock when Postgres max connections = 1!
          const resolved = await resolveEffectiveGroq(sessionId, tx);
          if (!resolved) {
            await logEvent(tx, fresh, { kind: "provider_failure", accepted: false, reason: "No Groq API key configured for live tool calling" });
            await tx.run.update({ where: { id: fresh.id }, data: { state: "FAILED", version: { increment: 1 } } });
            return null;
          }
          const windowAt = new Date(Math.floor(Date.now() / 3600000) * 3600000);
          const quota = await tx.$queryRaw<{ counter: number }[]>`
            INSERT INTO "meshmind"."QuotaWindow" ("scope", "windowAt", "counter") VALUES ('groq-live', ${windowAt}, 1)
            ON CONFLICT ("scope", "windowAt") DO UPDATE SET "counter" = "QuotaWindow"."counter" + 1
            WHERE "QuotaWindow"."counter" < 40 RETURNING "counter"`;
          if (!quota.length) {
            await logEvent(tx, fresh, { kind: "provider_failure", accepted: false, reason: "Hourly live inference quota reached" });
            await tx.run.update({ where: { id: fresh.id }, data: { state: "FAILED", version: { increment: 1 } } });
            return null;
          }
          const leaseId = randomUUID();
          await tx.run.update({
            where: { id: fresh.id },
            data: { leaseId, leaseUntil: new Date(Date.now() + 55_000), liveAttempts: { increment: 1 }, version: { increment: 1 } },
          });
          await logEvent(tx, fresh, {
            kind: "inference_started",
            accepted: true,
            reason: `Live Groq tool loop started (${resolved.model})`,
            evidence: { model: resolved.model, source: resolved.source, allowedTools: plan.allowedTools },
          });
          return {
            kind: "general",
            id: leaseId,
            version: expectedVersion + 1,
            apiKey: resolved.apiKey,
            model: resolved.model,
            plan,
            input,
            documents,
          };
        }

        // Deterministic execution mode (clear label, no fake LLM claim!)
        const artifact = executeDeterministicMission(plan, input, documents);
        await signedAction(
          tx,
          fresh,
          "ANALYST",
          plan.specialistPermission,
          "submit_report",
          { inputDigest: plan.inputDigest, missionType: artifact.missionType, toolCount: artifact.toolTrace.length, summary: artifact.summary.slice(0, 400) },
          "Deterministic specialist signed structured mission artifact",
        );
        const updatedPlan: MissionPlan = {
          ...plan,
          steps: plan.steps.map(s => (s.id === "step-execute" || s.id === "step-fetch" ? { ...s, status: "completed" as const } : s)),
        };
        patch = {
          state: "VERIFYING",
          artifact: artifact as unknown as Prisma.InputJsonValue,
          missionPlan: updatedPlan as unknown as Prisma.InputJsonValue,
          ...(artifact.attendance ? { report: artifact.attendance as unknown as Prisma.InputJsonValue } : {}),
        };
        break;
      }
      case "VERIFYING": {
        const artifact = fresh.artifact as unknown as MissionArtifact;
        const depth = fresh.depth === "thorough" ? "thorough" : "standard";
        const planRecord = fresh.missionPlan as unknown as (MissionPlan & { sourceSnapshots?: unknown; sourceSnapshotDigest?: string });
        let allDocuments: MissionDocument[] = [...documents];
        if (planRecord.sourceSnapshots !== undefined) {
          const parsedSnaps = z.array(missionDocumentSchema).safeParse(planRecord.sourceSnapshots);
          if (!parsedSnaps.success || digestDocuments(parsedSnaps.data) !== planRecord.sourceSnapshotDigest) {
            throw new ApiError(409, "source_integrity_failed");
          }
          allDocuments = [...allDocuments, ...parsedSnaps.data];
        }
        const verification = verifyMissionArtifact(plan, allDocuments, artifact, depth, fresh.threshold);
        await signedAction(
          tx,
          fresh,
          "VERIFIER",
          "report:verify",
          "verify_report",
          { pass: verification.pass, verifiedClaims: verification.verifiedClaims, unverifiedClaims: verification.unverifiedClaims, checks: verification.checks },
          verification.pass ? "Independent deterministic verification passed" : "Independent verification found mismatches",
        );
        const assignments = await tx.assignment.findMany({ where: { sessionId, runId: fresh.id } });
        const affected = verification.pass ? assignments : assignments.filter(a => a.role === "ANALYST");
        // Anti-reputation-farming: identical repeated inputDigest in the same workspace earns +5 only once!
        let credits: ReturnType<typeof recordReputation> = [];
        let duplicateDigest = false;
        if (verification.pass && plan.inputDigest) {
          const priorMatches = await tx.run.findMany({
            where: {
              sessionId,
              id: { not: fresh.id },
              state: "COMPLETED",
              fixtureVersion: GENERAL_MISSION_VERSION,
            },
            select: { missionPlan: true },
            take: 100,
          });
          duplicateDigest = priorMatches.some(r => (r.missionPlan as { inputDigest?: string } | null)?.inputDigest === plan.inputDigest);
        }
        if (!duplicateDigest) {
          credits = affected.flatMap(a => recordReputation([], { agentId: a.agentId, runId: fresh.id, decision: verification.pass ? "verified_contributor" : "disproven_worker" }));
          if (credits.length) await tx.reputationEvent.createMany({ data: credits.map(c => ({ ...c, sessionId })) });
        }
        // Settle cross-account network partner delegations idempotently (no repeat credit on duplicate digest).
        await tx.networkDelegation.updateMany({
          where: { runId: fresh.id, callerSessionId: sessionId, status: "pending" },
          data: verification.pass
            ? {
                status: "completed",
                decision: duplicateDigest ? "duplicate_digest_no_credit" : "verified_network_partner",
                reputationDelta: duplicateDigest ? 0 : 5,
              }
            : { status: "rejected", decision: "unverified_run", reputationDelta: 0 },
        });
        await logEvent(tx, fresh, {
          kind: "mission_result",
          accepted: verification.pass,
          reason: verification.pass
            ? (duplicateDigest ? "Verified mission completed (duplicate input digest — no repeat reputation farmed)" : "Verified mission completed; contributors credited +5 once")
            : "Mission artifact failed verification",
          evidence: { credits, duplicateDigest, verifiedClaims: verification.verifiedClaims, unverifiedClaims: verification.unverifiedClaims },
        });
        const updatedPlan: MissionPlan = {
          ...plan,
          steps: plan.steps.map(s => (s.id === "step-verify" ? { ...s, status: verification.pass ? ("completed" as const) : ("failed" as const) } : s)),
        };
        patch = {
          state: verification.pass ? "COMPLETED" : "REJECTED",
          verification: verification as unknown as Prisma.InputJsonValue,
          missionPlan: updatedPlan as unknown as Prisma.InputJsonValue,
        };
        break;
      }
      default:
        throw new ApiError(409, "terminal_run");
    }

    const updated = await tx.run.updateMany({
      where: { id: fresh.id, sessionId, version: expectedVersion, state: fresh.state },
      data: { ...patch, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw new ApiError(409, "stale_version");

    if (patch.state === "COMPLETED") {
      const completed = await tx.run.findFirstOrThrow({ where: { id: fresh.id, sessionId } });
      const planner = await assignedAgent(tx, completed, "PLANNER", "mission:plan");
      const specialist = await assignedAgent(tx, completed, "ANALYST");
      await signedReview(tx, completed, planner, specialist, 5);
    }
    return null;
  }, { timeout: 25_000 });
}

export async function advanceRun(sessionId: string, runId: string, expectedVersion: number) {
  const existing = await db().run.findFirst({ where: { id: runId, sessionId } });
  if (!existing) throw new ApiError(404, "run_not_found");
  if (!activeStates.includes(existing.state)) throw new ApiError(409, "terminal_run");
  if (existing.pausedAt) throw new ApiError(409, "run_paused");

  // Branch cleanly into the domain-independent general mission engine
  if (existing.fixtureVersion === GENERAL_MISSION_VERSION) {
    const lease = await advanceGeneralStep(sessionId, existing, expectedVersion);
    if (lease) {
      // Execute authorized connections + real Groq tool-calling loop OUTSIDE any DB transaction!
      const docs = [...lease.documents];
      const fetchedSnapshots: MissionDocument[] = [];
      const budget = executionBudgets[lease.input.executionMode];
      const isCancelled = async () => {
        const cur = await db().run.findFirst({
          where: { id: runId, sessionId },
          select: { state: true, version: true, leaseId: true, pausedAt: true, leaseUntil: true },
        });
        return (
          !cur ||
          cur.state !== "ANALYZING" ||
          cur.pausedAt !== null ||
          cur.version !== lease.version ||
          cur.leaseId !== lease.id ||
          !cur.leaseUntil ||
          cur.leaseUntil <= new Date()
        );
      };

      // Parallel fetch of all explicitly authorized independent sources BEFORE computing & verifying!
      if (lease.input.connectionIds.length > 0) {
        if (await isCancelled()) {
          await finishLiveGeneral(sessionId, runId, lease, null, fetchedSnapshots, null, "cancelled");
          return getRun(sessionId, runId);
        }
        const results = await Promise.allSettled(
          lease.input.connectionIds.map(async connId => {
            const res = await executeAuthorizedConnectionRead(sessionId, connId, lease.input.connectionIds, { objectiveQuery: lease.input.objective });
            return { connId, res };
          }),
        );
        let failedAny = false;
        for (const r of results) {
          if (r.status === "fulfilled") {
            const { connId, res } = r.value;
            const snap: MissionDocument = {
              id: `conn-${connId}`,
              name: res.sourceName.slice(0, 120),
              kind: "txt",
              byteSize: new TextEncoder().encode(res.text).byteLength,
              text: res.text.slice(0, 32_000),
              sourceLabel: `connection-snapshot:${createHash("sha256").update(res.text).digest("hex").slice(0, 16)}`,
            };
            fetchedSnapshots.push(snap);
            docs.push(snap);
          } else {
            failedAny = true;
          }
        }
        if (failedAny) {
          await finishLiveGeneral(sessionId, runId, lease, null, fetchedSnapshots, null, "connection_read_failed");
          return getRun(sessionId, runId);
        }
      }

      const baseArtifact = executeDeterministicMission(lease.plan, lease.input, docs);
      // If the user's assigned custom specialist has an external HTTPS endpoint, invoke it safely over pinned IPv4.
      const assignedAnalyst = await db().assignment.findFirst({
        where: { sessionId, runId, role: "ANALYST" },
        include: { agent: { select: { id: true, name: true, externalEndpoint: true, encryptedAuthToken: true } } },
      });
      if (assignedAnalyst?.agent.externalEndpoint) {
        const bearer = assignedAnalyst.agent.encryptedAuthToken
          ? decryptKey(assignedAnalyst.agent.encryptedAuthToken, `ext-agent:${sessionId}:${assignedAnalyst.agent.id}`, requireBackendConfig().keySecret)
          : undefined;
        const extRes = await invokeExternalAgent({
          endpoint: assignedAnalyst.agent.externalEndpoint,
          bearerToken: bearer,
          envelope: { runId, role: "ANALYST", inputDigest: lease.plan.inputDigest },
          task: {
            runId,
            role: "ANALYST",
            objective: lease.input.objective,
            allowedCapabilities: lease.plan.requiredCapabilities,
            sanitizedInput: docs.map(d => `[${d.name}]: ${(d.text ?? "").slice(0, 1500)}`).join("\n---\n"),
          },
        });
        if (extRes.ok) {
          baseArtifact.toolTrace.push({ tool: "external_agent_https", ok: true, summary: `${assignedAnalyst.agent.name}: ${extRes.response.summary.slice(0, 180)}` });
          baseArtifact.unverifiedNotes.push(`Hosted HTTPS agent (${assignedAnalyst.agent.name}) response recorded separately from deterministic verification.`);
        } else {
          baseArtifact.toolTrace.push({ tool: "external_agent_https", ok: false, summary: `${assignedAnalyst.agent.name} unreachable (${extRes.error})` });
        }
      }
      const contextSummary = docs.map(d => `[${d.name} (${d.kind})]: ${(d.text ?? "").slice(0, 1200)}`).join("\n---\n") || "Authorized connection mission";
      const loopResult = await runGroqToolLoop({
        apiKey: lease.apiKey,
        model: lease.model,
        objective: lease.input.objective,
        contextSummary,
        allowedTools: lease.plan.allowedTools,
        budgets: {
          maxModelCalls: budget.maxModelCalls,
          maxToolCalls: budget.maxToolCalls,
          maxOutputTokens: budget.maxOutputTokens,
          maxDurationMs: budget.maxDurationMs,
        },
        isCancelled,
        executeTool: async (name: ToolName, args: Record<string, unknown>) => {
          if (name === "read_authorized_connection") {
            const connId = String(args.connectionId ?? "");
            const existingSnap = fetchedSnapshots.find(s => s.id === `conn-${connId}`);
            if (existingSnap) {
              return { source: existingSnap.name, content: (existingSnap.text ?? "").slice(0, 6_000), snapshot: true };
            }
            const toolName = typeof args.toolName === "string" ? args.toolName : undefined;
            const res = await executeAuthorizedConnectionRead(sessionId, connId, lease.input.connectionIds, { toolName });
            const snap: MissionDocument = {
              id: `conn-${connId}-${randomUUID().slice(0, 6)}`,
              name: res.sourceName.slice(0, 120),
              kind: "txt",
              byteSize: new TextEncoder().encode(res.text).byteLength,
              text: res.text.slice(0, 32_000),
              sourceLabel: `connection-snapshot:${createHash("sha256").update(res.text).digest("hex").slice(0, 16)}`,
            };
            fetchedSnapshots.push(snap);
            docs.push(snap);
            return { source: snap.name, content: (snap.text ?? "").slice(0, 6_000) };
          }
          return runDeterministicTool(name, args, docs, lease.input.threshold ?? 75, {
            column: lease.input.whatIfColumn,
            factor: lease.input.whatIfFactor,
          });
        },
      });

      if (!loopResult.ok) {
        await finishLiveGeneral(sessionId, runId, lease, null, fetchedSnapshots, null, loopResult.reason);
      } else {
        // Keep deterministic facts strictly separate from unverified LLM-generated synthesis prose!
        const recomputed = executeDeterministicMission(lease.plan, lease.input, docs);
        const mergedArtifact: MissionArtifact = {
          ...recomputed,
          executionMode: "groq_tools",
          model: loopResult.model,
          llmSynthesis: {
            summary: loopResult.summary,
            highlights: loopResult.highlights,
            model: loopResult.model,
            status: "unverified_prose",
            note: "Model-generated synthesis is excluded from independent verification and reputation credit.",
          },
          toolTrace: [
            ...loopResult.trace.map(t => ({ tool: t.tool, summary: t.summary, ok: t.ok })),
            ...baseArtifact.toolTrace,
          ],
          sourceNames: [...new Set(docs.map(d => d.name))],
        };
        await finishLiveGeneral(sessionId, runId, lease, mergedArtifact, fetchedSnapshots, loopResult.usage as unknown as Prisma.InputJsonValue);
      }
    }
    return getRun(sessionId, runId);
  }

  // Legacy attendance + Attack Lab path (100% preserved)
  const lease: AnyLease | null = await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state)) throw new ApiError(409, "terminal_run");
    if (expectedVersion !== run.version) throw new ApiError(409, "stale_version");
    if (run.state === "ANALYZING" && run.mode === "live") return acquireLiveLease(tx, run);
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
        await signedAction(tx, run, "PLANNER", "mission:plan", "delegate", { fixtureVersion: run.fixtureVersion, ...(run.sourceDigest ? { sourceDigest: run.sourceDigest } : {}), assignments }, "Verified planner delegated mission to discovered agents");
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
        const verification = verifyAttendance(runRows(run), run.report, run.threshold, run.depth === "thorough" ? "thorough" : "standard");
        await signedAction(tx, run, "VERIFIER", "report:verify", "verify_report", verification, verification.pass ? "Independent evidence checks passed" : "Independent evidence checks failed");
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
            { label: "Independent verification rejected signed incorrect report", pass: !verification.pass },
            { label: "Exactly one attributable -15 ledger entry", pass: credits.length === 1 && credits[0].agentId === analyst?.agentId && credits[0].delta === -15 },
            { label: "Only the assigned worker's score changes (clamped)", pass: !!target && after.every(agent => {
              const old = before.find(item => item.id === agent.id);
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
      const completed = await tx.run.findFirstOrThrow({ where: { id: runId, sessionId } });
      const planner = await assignedAgent(tx, completed, "PLANNER", "mission:plan");
      const analyst = await assignedAgent(tx, completed, "ANALYST", "attendance:read");
      await signedReview(tx, completed, planner, analyst, 5);
      await signedReview(tx, completed, planner, analyst, 5);
    }
    return null;
  }, { timeout: 25_000 });
  if (lease && lease.kind === "legacy") {
    const result = await requestGroqReport(lease.config, lease.rows, lease.threshold);
    await finishLiveLegacy(sessionId, runId, lease, result);
  }
  return getRun(sessionId, runId);
}

export async function pauseRun(sessionId: string, runId: string) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state)) throw new ApiError(409, "terminal_run");
    if (!run.pausedAt) {
      const hadLease = !!run.leaseId;
      // Bump version and clear any active lease so in-flight model completions are discarded!
      await tx.run.update({
        where: { id: runId },
        data: { pausedAt: new Date(), version: { increment: 1 }, leaseId: null, leaseUntil: null },
      });
      await logEvent(tx, run, {
        kind: "mission_paused",
        accepted: true,
        reason: hadLease ? "Paused by user; active execution lease revoked" : "Paused by user; execution suspended",
      });
    }
  });
  return getRun(sessionId, runId);
}

export async function resumeRun(sessionId: string, runId: string) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state)) throw new ApiError(409, "terminal_run");
    if (run.pausedAt) {
      // Bump version atomically so any stale pre-pause step request receives 409 stale_version.
      await tx.run.update({ where: { id: runId }, data: { pausedAt: null, version: { increment: 1 } } });
      await logEvent(tx, run, { kind: "mission_resumed", accepted: true, reason: "Resumed by user" });
    }
  });
  return getRun(sessionId, runId);
}

export async function decideRunApproval(sessionId: string, runId: string, decision: "approve" | "reject") {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state) || !run.approvalRequired || run.approvalState !== "pending") {
      throw new ApiError(409, "no_pending_approval");
    }
    if (decision === "approve") {
      await tx.run.update({ where: { id: runId }, data: { approvalState: "approved", version: { increment: 1 } } });
      await logEvent(tx, run, { kind: "approval_granted", accepted: true, reason: "Human approved execution plan and authorized sources" });
    } else {
      await tx.run.update({
        where: { id: runId },
        data: { approvalState: "rejected", state: "CANCELLED", cancelledAt: new Date(), leaseId: null, leaseUntil: null, version: { increment: 1 } },
      });
      await logEvent(tx, run, { kind: "approval_rejected", accepted: false, reason: "Rejected by human reviewer; mission cancelled without credit" });
    }
  });
  return getRun(sessionId, runId);
}

export async function cancelRun(sessionId: string, runId: string) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (!activeStates.includes(run.state)) return;
    const result = await tx.run.updateMany({ where: { id: runId, sessionId, version: run.version, state: { in: activeStates } }, data: { state: "CANCELLED", version: { increment: 1 }, cancelledAt: new Date(), leaseId: null, leaseUntil: null, pausedAt: null } });
    if (result.count !== 1) throw new ApiError(409, "stale_version");
    await tx.networkDelegation.updateMany({
      where: { runId, callerSessionId: sessionId, status: "pending" },
      data: { status: "cancelled", decision: "cancelled", reputationDelta: 0 },
    });
    await logEvent(tx, run, { kind: "mission_cancelled", accepted: true, reason: "Stopped by session owner; no future step or credit" });
  });
  return getRun(sessionId, runId);
}

export async function setAgentEnabled(sessionId: string, agentId: string, enabled: boolean) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    if (await tx.run.count({ where: { sessionId, state: { in: activeStates } } })) throw new ApiError(409, "active_run_exists");
    const changed = await tx.agent.updateMany({ where: { id: agentId, sessionId }, data: { enabled } });
    if (changed.count !== 1) throw new ApiError(404, "agent_not_found");
  });
  return listAgents(sessionId);
}

export async function acknowledgeRun(sessionId: string, runId: string) {
  await db().$transaction(async tx => {
    await lockActiveSession(tx, sessionId);
    const run = await tx.run.findFirst({ where: { id: runId, sessionId } });
    if (!run) throw new ApiError(404, "run_not_found");
    if (run.state !== "REJECTED" && run.state !== "FAILED") throw new ApiError(409, "review_not_required");
    if (!run.reviewedAt) await tx.run.update({ where: { id: runId }, data: { reviewedAt: new Date() } });
  });
  return getRun(sessionId, runId);
}

// =============================================================================
// Follow-up grounded Q&A (persisted per run!)
// =============================================================================
export async function askRunQuestion(sessionId: string, runId: string, question: string, lang: "en" | "hi" = "en") {
  const run = await getRun(sessionId, runId);
  if (run.state !== "COMPLETED") throw new ApiError(409, "run_not_completed");
  const cleanQ = question.trim().slice(0, 300);
  if (!cleanQ) throw new ApiError(400, "invalid_request");

  let result: { answer: string; source: string | null; grounded: boolean };
  if (run.artifact) {
    result = answerMissionArtifact(run.artifact as unknown as MissionArtifact, true, cleanQ, lang);
  } else {
    const legacy = answerVerifiedReport(run.report, true, cleanQ, lang);
    result = { answer: legacy.answer, source: legacy.source, grounded: !!legacy.source };
  }

  const entry = await db().runQaEntry.create({
    data: {
      sessionId,
      runId,
      question: cleanQ,
      answer: result.answer,
      source: result.source,
      grounded: result.grounded,
      mode: "deterministic",
    },
    select: { id: true, question: true, answer: true, source: true, grounded: true, mode: true, createdAt: true },
  });
  return entry;
}

// =============================================================================
// Saved Missions CRUD (account-scoped reusable templates)
// =============================================================================
export const savedMissionSchema = z.object({
  title: z.string().trim().min(2).max(100),
  description: z.string().trim().max(280).default(""),
  missionType: z.enum(["attendance", "data_analysis", "summarize", "compare", "extract", "data_quality", "research", "what_if", "custom"]),
  objective: z.string().trim().min(5).max(1500),
  executionMode: z.enum(["fast", "balanced", "thorough"]).default("balanced"),
  depth: z.enum(["standard", "thorough"]).default("standard"),
  threshold: z.number().int().min(1).max(100).default(75),
  config: z.record(z.string(), z.unknown()).optional(),
  sourceConnectionIds: z.array(z.uuid()).max(5).default([]),
}).strict();

export async function listSavedMissions(sessionId: string) {
  return db().savedMission.findMany({ where: { sessionId }, orderBy: { updatedAt: "desc" }, take: 50 });
}

export async function createSavedMission(sessionId: string, raw: z.infer<typeof savedMissionSchema>) {
  const input = savedMissionSchema.parse(raw);
  const count = await db().savedMission.count({ where: { sessionId } });
  if (count >= 40) throw new ApiError(429, "saved_mission_limit_reached");
  return db().savedMission.create({
    data: {
      sessionId,
      title: input.title,
      description: input.description,
      missionType: input.missionType,
      objective: input.objective,
      executionMode: input.executionMode,
      depth: input.depth,
      threshold: input.threshold,
      config: (input.config ?? undefined) as Prisma.InputJsonValue | undefined,
      sourceConnectionIds: input.sourceConnectionIds,
    },
  });
}

export async function updateSavedMission(sessionId: string, id: string, raw: Partial<z.infer<typeof savedMissionSchema>>) {
  const existing = await db().savedMission.findFirst({ where: { id, sessionId } });
  if (!existing) throw new ApiError(404, "saved_mission_not_found");
  return db().savedMission.update({
    where: { id },
    data: {
      ...(raw.title !== undefined ? { title: raw.title.trim().slice(0, 100) } : {}),
      ...(raw.description !== undefined ? { description: raw.description.trim().slice(0, 280) } : {}),
      ...(raw.missionType !== undefined ? { missionType: raw.missionType } : {}),
      ...(raw.objective !== undefined ? { objective: raw.objective.trim().slice(0, 1500) } : {}),
      ...(raw.executionMode !== undefined ? { executionMode: raw.executionMode } : {}),
      ...(raw.depth !== undefined ? { depth: raw.depth } : {}),
      ...(raw.threshold !== undefined ? { threshold: raw.threshold } : {}),
      ...(raw.config !== undefined ? { config: raw.config as Prisma.InputJsonValue } : {}),
      ...(raw.sourceConnectionIds !== undefined ? { sourceConnectionIds: raw.sourceConnectionIds } : {}),
    },
  });
}

export async function duplicateSavedMission(sessionId: string, id: string) {
  const existing = await db().savedMission.findFirst({ where: { id, sessionId } });
  if (!existing) throw new ApiError(404, "saved_mission_not_found");
  const count = await db().savedMission.count({ where: { sessionId } });
  if (count >= 40) throw new ApiError(429, "saved_mission_limit_reached");
  return db().savedMission.create({
    data: {
      sessionId,
      title: `${existing.title} (copy)`.slice(0, 100),
      description: existing.description,
      missionType: existing.missionType,
      objective: existing.objective,
      executionMode: existing.executionMode,
      depth: existing.depth,
      threshold: existing.threshold,
      config: existing.config ?? undefined,
      sourceConnectionIds: existing.sourceConnectionIds,
    },
  });
}

export async function deleteSavedMission(sessionId: string, id: string) {
  const existing = await db().savedMission.findFirst({ where: { id, sessionId } });
  if (!existing) throw new ApiError(404, "saved_mission_not_found");
  await db().savedMission.delete({ where: { id } });
}
