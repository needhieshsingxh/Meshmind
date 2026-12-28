-- Additive, backward-compatible migration for domain-independent missions,
-- customizable agent profiles, saved connections, user provider keys,
-- reusable saved missions, connection activity logs, and follow-up Q&A history.
-- Does NOT drop, reset, or truncate any existing data or weaken RLS/grants.
BEGIN;

ALTER TABLE "meshmind"."Agent"
  ADD COLUMN IF NOT EXISTS "roleTitle" VARCHAR(48),
  ADD COLUMN IF NOT EXISTS "accentColor" VARCHAR(16),
  ADD COLUMN IF NOT EXISTS "description" VARCHAR(240),
  ADD COLUMN IF NOT EXISTS "isCustom" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "meshmind"."Run"
  ADD COLUMN IF NOT EXISTS "objective" TEXT,
  ADD COLUMN IF NOT EXISTS "missionType" VARCHAR(32) NOT NULL DEFAULT 'attendance',
  ADD COLUMN IF NOT EXISTS "missionInput" JSONB,
  ADD COLUMN IF NOT EXISTS "missionPlan" JSONB,
  ADD COLUMN IF NOT EXISTS "artifact" JSONB,
  ADD COLUMN IF NOT EXISTS "traceId" UUID,
  ADD COLUMN IF NOT EXISTS "executionMode" VARCHAR(12) NOT NULL DEFAULT 'balanced',
  ADD COLUMN IF NOT EXISTS "approvalRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "approvalState" VARCHAR(16),
  ADD COLUMN IF NOT EXISTS "pausedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "tokenUsage" JSONB;

ALTER TABLE "meshmind"."Run" DROP CONSTRAINT IF EXISTS "Run_live_attempts";
ALTER TABLE "meshmind"."Run" ADD CONSTRAINT "Run_live_attempts"
  CHECK ("liveAttempts" BETWEEN 0 AND 8 AND ("mode" = 'live' OR "liveAttempts" = 0));

ALTER TABLE "meshmind"."Run" DROP CONSTRAINT IF EXISTS "Run_lease_pair";
ALTER TABLE "meshmind"."Run" ADD CONSTRAINT "Run_lease_pair"
  CHECK (
    ("leaseId" IS NULL AND "leaseUntil" IS NULL)
    OR ("leaseId" IS NOT NULL AND "leaseUntil" IS NOT NULL AND "mode" = 'live' AND "state" = 'ANALYZING' AND "liveAttempts" BETWEEN 1 AND 8)
  );

ALTER TABLE "meshmind"."Run" ADD CONSTRAINT "Run_mission_type"
  CHECK ("missionType" IN ('attendance','data_analysis','summarize','compare','extract','data_quality','research','what_if','custom'));

ALTER TABLE "meshmind"."Run" ADD CONSTRAINT "Run_execution_mode"
  CHECK ("executionMode" IN ('fast','balanced','thorough'));

ALTER TABLE "meshmind"."Run" ADD CONSTRAINT "Run_approval_state"
  CHECK ("approvalState" IS NULL OR "approvalState" IN ('pending','approved','rejected'));

CREATE TABLE IF NOT EXISTS "meshmind"."Connection" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "name" VARCHAR(80) NOT NULL,
  "description" VARCHAR(240) NOT NULL DEFAULT '',
  "kind" VARCHAR(8) NOT NULL CHECK ("kind" IN ('api','mcp')),
  "url" VARCHAR(700) NOT NULL,
  "encryptedToken" TEXT,
  "hasToken" BOOLEAN NOT NULL DEFAULT false,
  "permissions" TEXT[] NOT NULL DEFAULT ARRAY['read']::TEXT[],
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "authorizedForMissions" BOOLEAN NOT NULL DEFAULT false,
  "lastTestedAt" TIMESTAMPTZ(3),
  "lastStatus" VARCHAR(40),
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "Connection_sessionId_idx" ON "meshmind"."Connection"("sessionId", "createdAt");
ALTER TABLE "meshmind"."Connection" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."Connection" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."ConnectionActivity" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "connectionId" UUID REFERENCES "meshmind"."Connection"("id") ON DELETE SET NULL,
  "kind" VARCHAR(16) NOT NULL,
  "action" VARCHAR(48) NOT NULL,
  "target" VARCHAR(160) NOT NULL,
  "outcome" VARCHAR(16) NOT NULL CHECK ("outcome" IN ('success','failed','denied')),
  "detail" VARCHAR(240),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ConnectionActivity_sessionId_createdAt_idx" ON "meshmind"."ConnectionActivity"("sessionId", "createdAt");
ALTER TABLE "meshmind"."ConnectionActivity" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."ConnectionActivity" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."UserProviderKey" (
  "sessionId" UUID PRIMARY KEY REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "provider" VARCHAR(16) NOT NULL DEFAULT 'groq' CHECK ("provider" IN ('groq')),
  "encryptedKey" TEXT NOT NULL,
  "maskedKey" VARCHAR(32) NOT NULL,
  "selectedModel" VARCHAR(64) NOT NULL,
  "lastTestedAt" TIMESTAMPTZ(3),
  "lastStatus" VARCHAR(40),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
ALTER TABLE "meshmind"."UserProviderKey" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."UserProviderKey" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."SavedMission" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "title" VARCHAR(100) NOT NULL,
  "description" VARCHAR(280) NOT NULL DEFAULT '',
  "missionType" VARCHAR(32) NOT NULL CHECK ("missionType" IN ('attendance','data_analysis','summarize','compare','extract','data_quality','research','what_if','custom')),
  "objective" TEXT NOT NULL,
  "executionMode" VARCHAR(12) NOT NULL DEFAULT 'balanced' CHECK ("executionMode" IN ('fast','balanced','thorough')),
  "depth" VARCHAR(12) NOT NULL DEFAULT 'standard' CHECK ("depth" IN ('standard','thorough')),
  "threshold" INTEGER NOT NULL DEFAULT 75 CHECK ("threshold" BETWEEN 1 AND 100),
  "config" JSONB,
  "sourceConnectionIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "SavedMission_sessionId_updatedAt_idx" ON "meshmind"."SavedMission"("sessionId", "updatedAt");
ALTER TABLE "meshmind"."SavedMission" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."SavedMission" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."RunQaEntry" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID NOT NULL,
  "runId" UUID NOT NULL,
  "question" VARCHAR(300) NOT NULL,
  "answer" TEXT NOT NULL,
  "source" VARCHAR(160),
  "grounded" BOOLEAN NOT NULL DEFAULT true,
  "mode" VARCHAR(16) NOT NULL DEFAULT 'deterministic',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "RunQaEntry_sessionId_runId_fkey" FOREIGN KEY ("sessionId", "runId") REFERENCES "meshmind"."Run"("sessionId", "id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "RunQaEntry_sessionId_runId_createdAt_idx" ON "meshmind"."RunQaEntry"("sessionId", "runId", "createdAt");
ALTER TABLE "meshmind"."RunQaEntry" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."RunQaEntry" FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
