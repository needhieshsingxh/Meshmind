-- Additive, backward-compatible migration for user profiles, avatars,
-- configurable API connection auth types/headers, and Google OAuth PKCE state.
-- Preserves all existing accounts, sessions, agents, and mission records.
BEGIN;

ALTER TABLE "meshmind"."DemoAccount"
  ADD COLUMN IF NOT EXISTS "fullName" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "email" VARCHAR(254),
  ADD COLUMN IF NOT EXISTS "avatarData" TEXT,
  ADD COLUMN IF NOT EXISTS "profileCompletedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now();

ALTER TABLE "meshmind"."Connection"
  ADD COLUMN IF NOT EXISTS "authType" VARCHAR(20) NOT NULL DEFAULT 'bearer',
  ADD COLUMN IF NOT EXISTS "authHeaderName" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "encryptedHeaders" TEXT,
  ADD COLUMN IF NOT EXISTS "hasHeaders" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "meshmind"."Connection" DROP CONSTRAINT IF EXISTS "Connection_auth_type";
ALTER TABLE "meshmind"."Connection" ADD CONSTRAINT "Connection_auth_type"
  CHECK ("authType" IN ('none','bearer','api_key','basic','custom_headers'));

CREATE TABLE IF NOT EXISTS "meshmind"."OAuthState" (
  "stateHash" CHAR(64) PRIMARY KEY,
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "provider" VARCHAR(24) NOT NULL CHECK ("provider" IN ('google_drive')),
  "codeVerifierEnc" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "OAuthState_sessionId_idx" ON "meshmind"."OAuthState"("sessionId", "expiresAt");
ALTER TABLE "meshmind"."OAuthState" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."OAuthState" FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
