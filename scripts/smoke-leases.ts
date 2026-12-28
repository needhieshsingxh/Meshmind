import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "../src/server/db";
import { createGuest } from "../src/server/sessions";
import {
  createGeneralMission,
  advanceRun,
  pauseRun,
  resumeRun,
  cancelRun,
} from "../src/server/runs";
import { saveProviderKey } from "../src/server/provider-keys";
import { parseTextDocument } from "../src/domain/document-parser";
import { executeDeterministicMission, planMissionObjective } from "../src/domain/mission-engine";

// Runs ONLY against the disposable local PGlite database started by smoke-product-local.sh!
if (!process.env.DATABASE_URL?.includes("127.0.0.1:55432")) {
  throw new Error("Refusing to run smoke-leases outside disposable local PGlite.");
}

async function main() {
  const { token } = await createGuest(process.env.DEMO_ACCESS_CODE ?? "");
  const sessionRow = await db().demoSession.findFirstOrThrow({ where: { tokenHash: (await import("node:crypto")).createHash("sha256").update(token).digest("hex") } });
  const sessionId = sessionRow.id;
  await saveProviderKey(sessionId, "gsk_lease_test_key_never_sent_99999", "openai/gpt-oss-20b");

  const doc = parseTextDocument("ld-1", "metrics.csv", "csv", "month,val\n2026-01,10\n2026-02,20");
  let run = await createGeneralMission(sessionId, {
    objective: "Analyze lease dataset",
    missionType: "data_analysis",
    deliverableFormat: "table",
    documents: [doc],
    connectionIds: [],
    executionMode: "balanced",
    mode: "live",
    approvalRequired: false,
    externalConsent: true,
  });

  // Advance QUEUED -> DISCOVERING -> ANALYZING
  for (let i = 0; i < 2; i++) {
    run = await advanceRun(sessionId, run.id, run.version);
  }
  assert.equal(run.state, "ANALYZING");

  // 1. Active live lease blocks concurrent step with 409 run_busy
  const activeLeaseId = randomUUID();
  await db().run.update({
    where: { id: run.id },
    data: { leaseId: activeLeaseId, leaseUntil: new Date(Date.now() + 30_000), liveAttempts: 1 },
  });
  await assert.rejects(() => advanceRun(sessionId, run.id, run.version), /run_busy/);

  // 2. Pause revokes active lease & bumps version atomically!
  const beforePauseVer = run.version;
  const paused = await pauseRun(sessionId, run.id);
  const afterPause = await db().run.findUniqueOrThrow({ where: { id: run.id } });
  assert.equal(afterPause.leaseId, null);
  assert.equal(afterPause.leaseUntil, null);
  assert.ok(afterPause.pausedAt !== null);
  assert.ok(paused.version > beforePauseVer);
  await assert.rejects(() => advanceRun(sessionId, run.id, beforePauseVer), /run_paused/);

  // 3. Resume bumps version; stale pre-pause version MUST fail with stale_version!
  const resumed = await resumeRun(sessionId, run.id);
  assert.ok(resumed.version > paused.version);
  await assert.rejects(() => advanceRun(sessionId, run.id, beforePauseVer), /stale_version/);

  // 4. Expired execution lease fails cleanly (FAILED) instead of issuing duplicate live requests!
  await db().run.update({
    where: { id: run.id },
    data: { leaseId: randomUUID(), leaseUntil: new Date(Date.now() - 5_000), liveAttempts: 1 },
  });
  const expired = await advanceRun(sessionId, run.id, resumed.version);
  assert.equal(expired.state, "FAILED");
  assert.equal(expired.reputation.length, 0);
  console.log("PASS: live active lease blocks concurrent step, pause revokes active lease & bumps version, resume rejects stale version, expired lease transitions to FAILED with zero credit.");

  // 5. Connection snapshot integrity tamper detection in VERIFYING!
  const connDoc = parseTextDocument("conn-abc", "Remote Docs", "txt", "Service uptime target remained 99.95% throughout Q4 with zero security incidents.");
  const snapInput = {
    objective: "Summarize remote docs",
    missionType: "summarize" as const,
    deliverableFormat: "summary" as const,
    documents: [connDoc],
    connectionIds: [],
    executionMode: "balanced" as const,
    mode: "fixture" as const,
    approvalRequired: false,
  };
  let snapRun = await createGeneralMission(sessionId, snapInput);
  for (let i = 0; i < 3; i++) {
    snapRun = await advanceRun(sessionId, snapRun.id, snapRun.version);
  }
  assert.equal(snapRun.state, "VERIFYING");
  const planned = planMissionObjective(snapInput);
  assert.ok(planned.ok);
  const validArt = executeDeterministicMission(planned.plan, snapInput, [connDoc]);
  // Inject a tampered snapshot digest into missionPlan and confirm VERIFYING rejects with source_integrity_failed!
  await db().run.update({
    where: { id: snapRun.id },
    data: {
      artifact: validArt,
      missionPlan: {
        ...(snapRun.missionPlan as object),
        sourceSnapshots: [connDoc],
        sourceSnapshotDigest: "0".repeat(64),
      },
    },
  });
  await assert.rejects(() => advanceRun(sessionId, snapRun.id, snapRun.version), /source_integrity_failed/);
  const cancelled = await cancelRun(sessionId, snapRun.id);
  assert.equal(cancelled.state, "CANCELLED");
  assert.equal(cancelled.reputation.length, 0);
  console.log("PASS: tampered sourceSnapshots digest rejected with source_integrity_failed and cancel leaves zero credit.");

  await db().$disconnect();
}

main().catch(err => {
  console.error("Lease smoke failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
