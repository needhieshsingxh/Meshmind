ALTER TABLE "meshmind"."Run"
 ADD COLUMN "depth" VARCHAR(12) NOT NULL DEFAULT 'standard',
 ADD COLUMN "reviewedAt" TIMESTAMPTZ(3),
 ADD CONSTRAINT "Run_depth" CHECK ("depth" IN ('standard','thorough')),
 ADD CONSTRAINT "Run_reviewed_state" CHECK ("reviewedAt" IS NULL OR "state" IN ('REJECTED','FAILED'));
