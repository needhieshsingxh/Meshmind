CREATE TABLE "meshmind"."DemoAccount" (
  "authUserId" uuid PRIMARY KEY,
  "handle" varchar(24) NOT NULL UNIQUE CHECK ("handle" ~ '^[a-z][a-z0-9-]{2,23}$'),
  "sessionId" uuid NOT NULL UNIQUE REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
ALTER TABLE "meshmind"."DemoAccount" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."DemoAccount" FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE "meshmind"."IntegrationEvent" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" uuid NOT NULL REFERENCES "meshmind"."DemoSession"(id) ON DELETE CASCADE,
  kind varchar(8) NOT NULL CHECK (kind IN ('api','mcp')),
  outcome varchar(8) NOT NULL CHECK (outcome IN ('success','failed')),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "IntegrationEvent_sessionId_createdAt_idx" ON "meshmind"."IntegrationEvent"("sessionId","createdAt");
ALTER TABLE "meshmind"."IntegrationEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."IntegrationEvent" FROM PUBLIC, anon, authenticated, service_role;
