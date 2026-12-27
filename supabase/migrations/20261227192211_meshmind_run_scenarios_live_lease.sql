-- Additive, backward-compatible migration. No row deletion/reset, no new API grants.
ALTER TABLE "meshmind"."Run"
  ADD COLUMN "scenario" VARCHAR(24) NOT NULL DEFAULT 'normal',
  ADD COLUMN "leaseId" UUID,
  ADD COLUMN "leaseUntil" TIMESTAMPTZ(3),
  ADD COLUMN "liveAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "Run_scenario_mode" CHECK ("scenario" IN ('normal','impersonation','fake-reviews','bad-work') AND ("mode" = 'fixture' OR "scenario" = 'normal')),
  ADD CONSTRAINT "Run_live_attempts" CHECK ("liveAttempts" BETWEEN 0 AND 1 AND ("mode" = 'live' OR "liveAttempts" = 0)),
  ADD CONSTRAINT "Run_lease_pair" CHECK (("leaseId" IS NULL AND "leaseUntil" IS NULL) OR ("leaseId" IS NOT NULL AND "leaseUntil" IS NOT NULL AND "mode" = 'live' AND "state" = 'ANALYZING' AND "liveAttempts" = 1));
