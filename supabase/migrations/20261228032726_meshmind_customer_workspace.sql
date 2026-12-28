BEGIN;
ALTER TABLE "meshmind"."DemoAccount" ADD COLUMN "kind" varchar(12) NOT NULL DEFAULT 'demo';
ALTER TABLE "meshmind"."DemoAccount" ADD CONSTRAINT "DemoAccount_kind" CHECK ("kind" IN ('demo','product'));
ALTER TABLE "meshmind"."Run" ADD COLUMN "sourceRows" jsonb, ADD COLUMN "sourceDigest" char(64);
ALTER TABLE "meshmind"."Run" ADD CONSTRAINT "Run_customer_source" CHECK (
  ("sourceRows" IS NULL AND "sourceDigest" IS NULL AND "fixtureVersion" <> 'customer-attendance-v1')
  OR ("scenario" = 'normal' AND "fixtureVersion" = 'customer-attendance-v1'
      AND "sourceRows" IS NOT NULL AND jsonb_typeof("sourceRows") = 'array'
      AND "sourceDigest" IS NOT NULL AND "sourceDigest" ~ '^[a-f0-9]{64}$')
);
COMMIT;
