-- Additive migration v7: configurable agent social participation + collaboration responses
ALTER TABLE "meshmind"."Agent"
  ADD COLUMN IF NOT EXISTS "socialEnabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "meshmind"."CollaborationRequest"
  ADD COLUMN IF NOT EXISTS "response" TEXT,
  ADD COLUMN IF NOT EXISTS "respondedAt" TIMESTAMPTZ(3);

ALTER TABLE "meshmind"."CollaborationRequest"
  DROP CONSTRAINT IF EXISTS "CollaborationRequest_status_check";

ALTER TABLE "meshmind"."CollaborationRequest"
  ADD CONSTRAINT "CollaborationRequest_status_check"
  CHECK ("status" IN ('pending','accepted','declined','completed','cancelled'));
