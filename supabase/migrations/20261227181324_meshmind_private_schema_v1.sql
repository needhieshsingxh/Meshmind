-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "meshmind";

-- CreateEnum
CREATE TYPE "meshmind"."RunState" AS ENUM ('QUEUED', 'DISCOVERING', 'ANALYZING', 'VERIFYING', 'COMPLETED', 'REJECTED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "meshmind"."AgentRole" AS ENUM ('PLANNER', 'ANALYST', 'VERIFIER');

-- CreateTable
CREATE TABLE "meshmind"."DemoSession" (
    "id" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "runCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DemoSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meshmind"."QuotaWindow" (
    "scope" VARCHAR(64) NOT NULL,
    "windowAt" TIMESTAMPTZ(3) NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "QuotaWindow_pkey" PRIMARY KEY ("scope","windowAt")
);

-- CreateTable
CREATE TABLE "meshmind"."Agent" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "slug" VARCHAR(32) NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "ownerLabel" VARCHAR(80) NOT NULL,
    "capabilities" TEXT[],
    "permissions" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "publicKey" TEXT NOT NULL,
    "encryptedKey" TEXT NOT NULL,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meshmind"."Run" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "fixtureVersion" VARCHAR(40) NOT NULL,
    "state" "meshmind"."RunState" NOT NULL DEFAULT 'QUEUED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "mode" VARCHAR(16) NOT NULL DEFAULT 'fixture',
    "threshold" INTEGER NOT NULL DEFAULT 75,
    "report" JSONB,
    "verification" JSONB,
    "discovery" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),

    CONSTRAINT "Run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meshmind"."Assignment" (
    "sessionId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "role" "meshmind"."AgentRole" NOT NULL,
    "reason" VARCHAR(200) NOT NULL,

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("runId","role")
);

-- CreateTable
CREATE TABLE "meshmind"."ActionEvent" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "agentId" UUID,
    "sequence" INTEGER NOT NULL,
    "kind" VARCHAR(48) NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "accepted" BOOLEAN NOT NULL,
    "envelope" JSONB,
    "evidence" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meshmind"."ConsumedNonce" (
    "sessionId" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "nonce" UUID NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsumedNonce_pkey" PRIMARY KEY ("agentId","nonce")
);

-- CreateTable
CREATE TABLE "meshmind"."ReputationEvent" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "delta" INTEGER NOT NULL,
    "decision" VARCHAR(32) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReputationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meshmind"."Review" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DemoSession_tokenHash_key" ON "meshmind"."DemoSession"("tokenHash");

-- CreateIndex
CREATE INDEX "DemoSession_expiresAt_idx" ON "meshmind"."DemoSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Agent_sessionId_id_key" ON "meshmind"."Agent"("sessionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Agent_sessionId_slug_key" ON "meshmind"."Agent"("sessionId", "slug");

-- CreateIndex
CREATE INDEX "Run_sessionId_createdAt_idx" ON "meshmind"."Run"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Run_sessionId_id_key" ON "meshmind"."Run"("sessionId", "id");

-- CreateIndex
CREATE INDEX "Assignment_sessionId_agentId_idx" ON "meshmind"."Assignment"("sessionId", "agentId");

-- CreateIndex
CREATE INDEX "Assignment_sessionId_runId_idx" ON "meshmind"."Assignment"("sessionId", "runId");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_runId_agentId_key" ON "meshmind"."Assignment"("runId", "agentId");

-- CreateIndex
CREATE INDEX "ActionEvent_sessionId_runId_createdAt_idx" ON "meshmind"."ActionEvent"("sessionId", "runId", "createdAt");

-- CreateIndex
CREATE INDEX "ActionEvent_sessionId_agentId_idx" ON "meshmind"."ActionEvent"("sessionId", "agentId");

-- CreateIndex
CREATE UNIQUE INDEX "ActionEvent_runId_sequence_key" ON "meshmind"."ActionEvent"("runId", "sequence");

-- CreateIndex
CREATE INDEX "ConsumedNonce_sessionId_runId_idx" ON "meshmind"."ConsumedNonce"("sessionId", "runId");

-- CreateIndex
CREATE INDEX "ConsumedNonce_sessionId_agentId_idx" ON "meshmind"."ConsumedNonce"("sessionId", "agentId");

-- CreateIndex
CREATE INDEX "ReputationEvent_sessionId_agentId_idx" ON "meshmind"."ReputationEvent"("sessionId", "agentId");

-- CreateIndex
CREATE INDEX "ReputationEvent_sessionId_runId_idx" ON "meshmind"."ReputationEvent"("sessionId", "runId");

-- CreateIndex
CREATE UNIQUE INDEX "ReputationEvent_agentId_runId_key" ON "meshmind"."ReputationEvent"("agentId", "runId");

-- CreateIndex
CREATE INDEX "Review_sessionId_authorId_idx" ON "meshmind"."Review"("sessionId", "authorId");

-- CreateIndex
CREATE INDEX "Review_sessionId_targetId_idx" ON "meshmind"."Review"("sessionId", "targetId");

-- CreateIndex
CREATE INDEX "Review_sessionId_runId_idx" ON "meshmind"."Review"("sessionId", "runId");

-- CreateIndex
CREATE UNIQUE INDEX "Review_runId_authorId_targetId_key" ON "meshmind"."Review"("runId", "authorId", "targetId");

-- AddForeignKey
ALTER TABLE "meshmind"."Agent" ADD CONSTRAINT "Agent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."Run" ADD CONSTRAINT "Run_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."Assignment" ADD CONSTRAINT "Assignment_sessionId_runId_fkey" FOREIGN KEY ("sessionId", "runId") REFERENCES "meshmind"."Run"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."Assignment" ADD CONSTRAINT "Assignment_sessionId_agentId_fkey" FOREIGN KEY ("sessionId", "agentId") REFERENCES "meshmind"."Agent"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."ActionEvent" ADD CONSTRAINT "ActionEvent_sessionId_runId_fkey" FOREIGN KEY ("sessionId", "runId") REFERENCES "meshmind"."Run"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."ActionEvent" ADD CONSTRAINT "ActionEvent_sessionId_agentId_fkey" FOREIGN KEY ("sessionId", "agentId") REFERENCES "meshmind"."Agent"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."ConsumedNonce" ADD CONSTRAINT "ConsumedNonce_sessionId_agentId_fkey" FOREIGN KEY ("sessionId", "agentId") REFERENCES "meshmind"."Agent"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."ConsumedNonce" ADD CONSTRAINT "ConsumedNonce_sessionId_runId_fkey" FOREIGN KEY ("sessionId", "runId") REFERENCES "meshmind"."Run"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."ReputationEvent" ADD CONSTRAINT "ReputationEvent_sessionId_agentId_fkey" FOREIGN KEY ("sessionId", "agentId") REFERENCES "meshmind"."Agent"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."ReputationEvent" ADD CONSTRAINT "ReputationEvent_sessionId_runId_fkey" FOREIGN KEY ("sessionId", "runId") REFERENCES "meshmind"."Run"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."Review" ADD CONSTRAINT "Review_sessionId_runId_fkey" FOREIGN KEY ("sessionId", "runId") REFERENCES "meshmind"."Run"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."Review" ADD CONSTRAINT "Review_sessionId_authorId_fkey" FOREIGN KEY ("sessionId", "authorId") REFERENCES "meshmind"."Agent"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meshmind"."Review" ADD CONSTRAINT "Review_sessionId_targetId_fkey" FOREIGN KEY ("sessionId", "targetId") REFERENCES "meshmind"."Agent"("sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Private server-only schema. PostgreSQL owner/service credentials are never sent to clients.
REVOKE ALL ON SCHEMA "meshmind" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA "meshmind" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA "meshmind" FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "meshmind"."DemoSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meshmind"."QuotaWindow" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meshmind"."Agent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meshmind"."Run" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meshmind"."Assignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meshmind"."ActionEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meshmind"."ConsumedNonce" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meshmind"."ReputationEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meshmind"."Review" ENABLE ROW LEVEL SECURITY;
-- No browser-facing policies or grants. Server enforces per-session ownership.
ALTER TABLE "meshmind"."DemoSession" ADD CONSTRAINT "DemoSession_runCount_bounds" CHECK ("runCount" BETWEEN 0 AND 10), ADD CONSTRAINT "DemoSession_expiry" CHECK ("expiresAt" > "createdAt"), ADD CONSTRAINT "DemoSession_tokenHash_format" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "meshmind"."QuotaWindow" ADD CONSTRAINT "QuotaWindow_counter_bounds" CHECK ("counter" >= 0);
ALTER TABLE "meshmind"."Agent" ALTER COLUMN "capabilities" SET NOT NULL, ALTER COLUMN "permissions" SET NOT NULL;
ALTER TABLE "meshmind"."Run" ADD CONSTRAINT "Run_threshold_bounds" CHECK ("threshold" BETWEEN 1 AND 100), ADD CONSTRAINT "Run_version_nonnegative" CHECK ("version" >= 0), ADD CONSTRAINT "Run_mode" CHECK ("mode" IN ('fixture','live')), ADD CONSTRAINT "Run_cancel_state" CHECK (("state" = 'CANCELLED') = ("cancelledAt" IS NOT NULL));
ALTER TABLE "meshmind"."ActionEvent" ADD CONSTRAINT "ActionEvent_sequence_positive" CHECK ("sequence" > 0);
ALTER TABLE "meshmind"."ReputationEvent" ADD CONSTRAINT "ReputationEvent_decision_delta" CHECK (("decision" = 'verified_contributor' AND "delta" = 5) OR ("decision" = 'disproven_worker' AND "delta" = -15));
ALTER TABLE "meshmind"."Review" ADD CONSTRAINT "Review_rating_bounds" CHECK ("rating" BETWEEN 1 AND 5), ADD CONSTRAINT "Review_no_self" CHECK ("authorId" <> "targetId");
CREATE UNIQUE INDEX "Run_one_active_per_session" ON "meshmind"."Run" ("sessionId") WHERE "state" IN ('QUEUED','DISCOVERING','ANALYZING','VERIFYING');
