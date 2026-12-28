-- Additive migration v6: Replace Hugging Face provider check with NVIDIA NIM & Cloudflare Workers AI.
-- Preserves all existing accounts, agents, conversations, connections, and telemetry.
BEGIN;

UPDATE "meshmind"."DemoAccount"
  SET "preferredProvider" = 'auto'
  WHERE "preferredProvider" = 'huggingface';

UPDATE "meshmind"."Agent"
  SET "preferredProvider" = 'auto'
  WHERE "preferredProvider" = 'huggingface';

ALTER TABLE "meshmind"."ProviderCredential" DROP CONSTRAINT IF EXISTS "ProviderCredential_provider_check";
ALTER TABLE "meshmind"."ProviderCredential" ADD CONSTRAINT "ProviderCredential_provider_check"
  CHECK ("provider" IN ('groq','cerebras','gemini','openrouter','nvidia','cloudflare','tavily'));

COMMIT;
