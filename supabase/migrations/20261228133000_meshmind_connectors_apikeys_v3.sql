-- Additive migration v3: verified email timestamp, extensible connector catalog
-- fields (provider, queryParams, selectedResources, status), expanded OAuthState
-- providers, and scoped revocable inbound Meshmind API keys.
-- Preserves all existing accounts, sessions, agents, missions, and connections.
BEGIN;

ALTER TABLE "meshmind"."DemoAccount"
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMPTZ(3);

ALTER TABLE "meshmind"."Connection"
  ADD COLUMN IF NOT EXISTS "provider" VARCHAR(24) NOT NULL DEFAULT 'custom_rest',
  ADD COLUMN IF NOT EXISTS "queryParams" JSONB,
  ADD COLUMN IF NOT EXISTS "selectedResources" JSONB,
  ADD COLUMN IF NOT EXISTS "status" VARCHAR(24) NOT NULL DEFAULT 'disconnected';

-- Backfill provider/status cleanly for existing rows
UPDATE "meshmind"."Connection"
SET "provider" = CASE
  WHEN "kind" = 'mcp' THEN 'custom_mcp'
  WHEN "url" LIKE 'https://www.googleapis.com/drive/%' THEN 'google_drive'
  WHEN "url" LIKE 'https://gmail.googleapis.com/%' THEN 'gmail'
  WHEN "url" LIKE 'https://api.github.com/%' THEN 'github'
  WHEN "url" LIKE 'https://api.notion.com/%' THEN 'notion'
  WHEN "url" LIKE 'https://slack.com/api/%' THEN 'slack'
  ELSE 'custom_rest'
END
WHERE "provider" = 'custom_rest' AND "kind" = 'mcp' OR "url" LIKE 'https://www.googleapis.com/drive/%';

UPDATE "meshmind"."Connection"
SET "status" = CASE
  WHEN NOT "enabled" THEN 'disconnected'
  WHEN "lastStatus" LIKE 'HTTP 2%' OR "lastStatus" LIKE 'connected%' OR "lastStatus" = 'oauth_connected' THEN 'connected'
  WHEN "lastStatus" IS NOT NULL AND "lastStatus" <> '' THEN 'error'
  ELSE 'disconnected'
END
WHERE "status" = 'disconnected';

ALTER TABLE "meshmind"."Connection" DROP CONSTRAINT IF EXISTS "Connection_provider_check";
ALTER TABLE "meshmind"."Connection" ADD CONSTRAINT "Connection_provider_check"
  CHECK ("provider" IN ('google_drive','github','gmail','notion','slack','custom_rest','custom_mcp'));

ALTER TABLE "meshmind"."Connection" DROP CONSTRAINT IF EXISTS "Connection_status_check";
ALTER TABLE "meshmind"."Connection" ADD CONSTRAINT "Connection_status_check"
  CHECK ("status" IN ('connected','disconnected','setup_required','error'));

ALTER TABLE "meshmind"."OAuthState" DROP CONSTRAINT IF EXISTS "OAuthState_provider_check";
ALTER TABLE "meshmind"."OAuthState" ADD CONSTRAINT "OAuthState_provider_check"
  CHECK ("provider" IN ('google_drive','gmail','github','notion','slack','custom_mcp'));

CREATE TABLE IF NOT EXISTS "meshmind"."ApiKey" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "name" VARCHAR(80) NOT NULL,
  "keyPrefix" VARCHAR(20) NOT NULL,
  "keyHash" CHAR(64) NOT NULL UNIQUE,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY['agents:read','missions:read']::TEXT[],
  "lastUsedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ApiKey_sessionId_idx" ON "meshmind"."ApiKey"("sessionId", "createdAt");
ALTER TABLE "meshmind"."ApiKey" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."ApiKey" FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
