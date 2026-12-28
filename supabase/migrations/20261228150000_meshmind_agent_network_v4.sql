-- Additive migration v4: Agent social network visibility, per-agent model &
-- instructions, authenticated external HTTPS agent protocol metadata,
-- cross-account NetworkDelegation ledger, and OAuth refresh token storage.
-- Preserves all existing accounts, sessions, agents, missions, and connections.
BEGIN;

ALTER TABLE "meshmind"."Agent"
  ADD COLUMN IF NOT EXISTS "visibility" VARCHAR(12) NOT NULL DEFAULT 'private',
  ADD COLUMN IF NOT EXISTS "model" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "instructions" VARCHAR(1000),
  ADD COLUMN IF NOT EXISTS "externalEndpoint" VARCHAR(700),
  ADD COLUMN IF NOT EXISTS "encryptedAuthToken" TEXT,
  ADD COLUMN IF NOT EXISTS "hasExternalAuth" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now();

ALTER TABLE "meshmind"."Agent" DROP CONSTRAINT IF EXISTS "Agent_visibility_check";
ALTER TABLE "meshmind"."Agent" ADD CONSTRAINT "Agent_visibility_check"
  CHECK ("visibility" IN ('private','network'));

ALTER TABLE "meshmind"."Connection"
  ADD COLUMN IF NOT EXISTS "encryptedRefreshToken" TEXT,
  ADD COLUMN IF NOT EXISTS "tokenExpiresAt" TIMESTAMPTZ(3);

CREATE TABLE IF NOT EXISTS "meshmind"."NetworkDelegation" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "runId" UUID NOT NULL,
  "callerSessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "targetAgentId" UUID NOT NULL REFERENCES "meshmind"."Agent"("id") ON DELETE CASCADE,
  "targetSessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "role" VARCHAR(16) NOT NULL,
  "status" VARCHAR(16) NOT NULL CHECK ("status" IN ('pending','accepted','rejected','completed','failed','cancelled')),
  "reputationDelta" INTEGER NOT NULL DEFAULT 0,
  "decision" VARCHAR(32) NOT NULL,
  "payloadDigest" CHAR(64) NOT NULL,
  "signatureValid" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "NetworkDelegation_run_target_key" UNIQUE ("runId", "targetAgentId")
);
CREATE INDEX IF NOT EXISTS "NetworkDelegation_target_idx" ON "meshmind"."NetworkDelegation"("targetAgentId", "createdAt");
CREATE INDEX IF NOT EXISTS "NetworkDelegation_caller_idx" ON "meshmind"."NetworkDelegation"("callerSessionId", "createdAt");
ALTER TABLE "meshmind"."NetworkDelegation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."NetworkDelegation" FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
