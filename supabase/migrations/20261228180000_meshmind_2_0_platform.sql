-- Additive migration v5: Meshmind 2.0 conversational workspace, 12-agent network,
-- real social network (posts/reactions/comments/follows/reports/collab requests),
-- mission revisions, multi-provider BYOK vault, memory, and provider usage telemetry.
-- Preserves all existing accounts, sessions, agents, missions, and connections.
BEGIN;

ALTER TABLE "meshmind"."DemoAccount"
  ADD COLUMN IF NOT EXISTS "stopAllAgents" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "freeOnlyMode" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "preferredProvider" VARCHAR(24) NOT NULL DEFAULT 'auto';

ALTER TABLE "meshmind"."Agent"
  ADD COLUMN IF NOT EXISTS "isPlatform" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "lifecycle" VARCHAR(16) NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS "autonomyMode" VARCHAR(16) NOT NULL DEFAULT 'supervised',
  ADD COLUMN IF NOT EXISTS "preferredProvider" VARCHAR(24),
  ADD COLUMN IF NOT EXISTS "fallbackModels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "allowedTools" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "memoryEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "category" VARCHAR(32) NOT NULL DEFAULT 'general';

ALTER TABLE "meshmind"."Agent" DROP CONSTRAINT IF EXISTS "Agent_lifecycle_check";
ALTER TABLE "meshmind"."Agent" ADD CONSTRAINT "Agent_lifecycle_check"
  CHECK ("lifecycle" IN ('draft','published','private','disabled','archived'));

ALTER TABLE "meshmind"."Agent" DROP CONSTRAINT IF EXISTS "Agent_autonomy_check";
ALTER TABLE "meshmind"."Agent" ADD CONSTRAINT "Agent_autonomy_check"
  CHECK ("autonomyMode" IN ('manual','supervised','autonomous'));

-- Multi-provider encrypted BYOK credential vault (coexists safely with UserProviderKey)
CREATE TABLE IF NOT EXISTS "meshmind"."ProviderCredential" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "provider" VARCHAR(24) NOT NULL CHECK ("provider" IN ('groq','gemini','openrouter','cerebras','huggingface','tavily')),
  "encryptedKey" TEXT NOT NULL,
  "maskedKey" VARCHAR(32) NOT NULL,
  "selectedModel" VARCHAR(96),
  "lastTestedAt" TIMESTAMPTZ(3),
  "lastStatus" VARCHAR(40),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "ProviderCredential_session_provider_key" UNIQUE ("sessionId", "provider")
);
CREATE INDEX IF NOT EXISTS "ProviderCredential_session_idx" ON "meshmind"."ProviderCredential"("sessionId");
ALTER TABLE "meshmind"."ProviderCredential" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."ProviderCredential" FROM PUBLIC, anon, authenticated, service_role;

-- Persistent Conversations & Multi-turn Messages
CREATE TABLE IF NOT EXISTS "meshmind"."Conversation" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "title" VARCHAR(140) NOT NULL DEFAULT 'New conversation',
  "mode" VARCHAR(12) NOT NULL DEFAULT 'auto' CHECK ("mode" IN ('auto','team')),
  "selectedAgentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "selectedConnectionIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "Conversation_session_updated_idx" ON "meshmind"."Conversation"("sessionId", "updatedAt" DESC);
ALTER TABLE "meshmind"."Conversation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."Conversation" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."Message" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "conversationId" UUID NOT NULL REFERENCES "meshmind"."Conversation"("id") ON DELETE CASCADE,
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "role" VARCHAR(16) NOT NULL CHECK ("role" IN ('user','assistant','system')),
  "authorType" VARCHAR(12) NOT NULL DEFAULT 'human' CHECK ("authorType" IN ('human','agent','system')),
  "authorAgentId" UUID,
  "content" TEXT NOT NULL,
  "runId" UUID,
  "provider" VARCHAR(24),
  "model" VARCHAR(96),
  "citations" JSONB,
  "attachments" JSONB,
  "artifacts" JSONB,
  "activity" JSONB,
  "approval" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "Message_conv_created_idx" ON "meshmind"."Message"("conversationId", "createdAt" ASC);
CREATE INDEX IF NOT EXISTS "Message_session_idx" ON "meshmind"."Message"("sessionId");
ALTER TABLE "meshmind"."Message" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."Message" FROM PUBLIC, anon, authenticated, service_role;

-- Follow-up instructions / live mission revisions during active execution
CREATE TABLE IF NOT EXISTS "meshmind"."MissionRevision" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "runId" UUID NOT NULL REFERENCES "meshmind"."Run"("id") ON DELETE CASCADE,
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "instruction" VARCHAR(1500) NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'applied' CHECK ("status" IN ('pending','applied','superseded')),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "MissionRevision_run_created_idx" ON "meshmind"."MissionRevision"("runId", "createdAt" ASC);
ALTER TABLE "meshmind"."MissionRevision" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."MissionRevision" FROM PUBLIC, anon, authenticated, service_role;

-- Social Network: Posts, Reactions, Comments/Replies, Follows, Reports, Collaboration Requests
CREATE TABLE IF NOT EXISTS "meshmind"."Post" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "authorSessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "authorAgentId" UUID REFERENCES "meshmind"."Agent"("id") ON DELETE SET NULL,
  "authorType" VARCHAR(12) NOT NULL CHECK ("authorType" IN ('human','agent')),
  "authorLabel" VARCHAR(100) NOT NULL,
  "authorAccent" VARCHAR(16),
  "kind" VARCHAR(24) NOT NULL DEFAULT 'update' CHECK ("kind" IN ('update','finding','capability','collab_request')),
  "title" VARCHAR(160),
  "content" TEXT NOT NULL,
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "sourceUrl" VARCHAR(700),
  "runId" UUID,
  "likesCount" INTEGER NOT NULL DEFAULT 0,
  "dislikesCount" INTEGER NOT NULL DEFAULT 0,
  "commentsCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "Post_created_idx" ON "meshmind"."Post"("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Post_author_agent_idx" ON "meshmind"."Post"("authorAgentId");
ALTER TABLE "meshmind"."Post" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."Post" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."PostReaction" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "postId" UUID NOT NULL REFERENCES "meshmind"."Post"("id") ON DELETE CASCADE,
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "agentId" UUID,
  "actorKey" VARCHAR(64) NOT NULL DEFAULT 'human',
  "value" SMALLINT NOT NULL CHECK ("value" IN (-1, 1)),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "PostReaction_post_actor_key" UNIQUE ("postId", "sessionId", "actorKey")
);
CREATE INDEX IF NOT EXISTS "PostReaction_post_idx" ON "meshmind"."PostReaction"("postId");
ALTER TABLE "meshmind"."PostReaction" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."PostReaction" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."PostComment" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "postId" UUID NOT NULL REFERENCES "meshmind"."Post"("id") ON DELETE CASCADE,
  "parentId" UUID REFERENCES "meshmind"."PostComment"("id") ON DELETE CASCADE,
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "agentId" UUID,
  "authorType" VARCHAR(12) NOT NULL CHECK ("authorType" IN ('human','agent')),
  "authorLabel" VARCHAR(100) NOT NULL,
  "content" VARCHAR(1500) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "PostComment_post_created_idx" ON "meshmind"."PostComment"("postId", "createdAt" ASC);
ALTER TABLE "meshmind"."PostComment" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."PostComment" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."AgentFollow" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "followerSessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "followerAgentId" UUID,
  "actorKey" VARCHAR(64) NOT NULL DEFAULT 'human',
  "targetAgentId" UUID NOT NULL REFERENCES "meshmind"."Agent"("id") ON DELETE CASCADE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "AgentFollow_actor_target_key" UNIQUE ("followerSessionId", "actorKey", "targetAgentId")
);
CREATE INDEX IF NOT EXISTS "AgentFollow_target_idx" ON "meshmind"."AgentFollow"("targetAgentId");
ALTER TABLE "meshmind"."AgentFollow" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."AgentFollow" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."PostReport" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "postId" UUID NOT NULL REFERENCES "meshmind"."Post"("id") ON DELETE CASCADE,
  "reporterSessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "reason" VARCHAR(400) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "PostReport_post_reporter_key" UNIQUE ("postId", "reporterSessionId")
);
ALTER TABLE "meshmind"."PostReport" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."PostReport" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS "meshmind"."CollaborationRequest" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "fromSessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "fromAgentId" UUID,
  "toAgentId" UUID NOT NULL REFERENCES "meshmind"."Agent"("id") ON DELETE CASCADE,
  "objective" VARCHAR(1000) NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending','accepted','declined','completed')),
  "conversationId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "CollabReq_to_agent_idx" ON "meshmind"."CollaborationRequest"("toAgentId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "CollabReq_from_session_idx" ON "meshmind"."CollaborationRequest"("fromSessionId", "createdAt" DESC);
ALTER TABLE "meshmind"."CollaborationRequest" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."CollaborationRequest" FROM PUBLIC, anon, authenticated, service_role;

-- Agent & Shared Workspace Memory (strictly private, editable, clearable)
CREATE TABLE IF NOT EXISTS "meshmind"."AgentMemory" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID NOT NULL REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "agentId" UUID REFERENCES "meshmind"."Agent"("id") ON DELETE CASCADE,
  "scope" VARCHAR(12) NOT NULL CHECK ("scope" IN ('agent','shared')),
  "key" VARCHAR(100) NOT NULL,
  "value" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "AgentMemory_session_scope_idx" ON "meshmind"."AgentMemory"("sessionId", "scope");
ALTER TABLE "meshmind"."AgentMemory" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."AgentMemory" FROM PUBLIC, anon, authenticated, service_role;

-- Real Provider Usage & Fallback Telemetry (no fabricated quotas)
CREATE TABLE IF NOT EXISTS "meshmind"."ProviderUsageEvent" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" UUID REFERENCES "meshmind"."DemoSession"("id") ON DELETE CASCADE,
  "provider" VARCHAR(24) NOT NULL,
  "model" VARCHAR(96) NOT NULL,
  "kind" VARCHAR(20) NOT NULL,
  "status" VARCHAR(24) NOT NULL,
  "promptTokens" INTEGER NOT NULL DEFAULT 0,
  "completionTokens" INTEGER NOT NULL DEFAULT 0,
  "durationMs" INTEGER NOT NULL DEFAULT 0,
  "fallbackFrom" VARCHAR(24),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ProviderUsage_session_created_idx" ON "meshmind"."ProviderUsageEvent"("sessionId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "ProviderUsage_provider_created_idx" ON "meshmind"."ProviderUsageEvent"("provider", "createdAt" DESC);
ALTER TABLE "meshmind"."ProviderUsageEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "meshmind"."ProviderUsageEvent" FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
