import { loadEnvConfig } from "@next/env";
import { Client } from "pg";
import { productAuthSettings } from "../src/domain/product";
import { voiceConfig } from "../src/domain/voice";
import { accountSettings } from "../src/domain/account";
import { endpointSettings } from "../src/domain/integrations";
import { validateBackendConfig } from "../src/domain/backend-config";

// Use the same .env.local precedence and variable expansion as Next.js dev.
loadEnvConfig(process.cwd(), true, { info: () => undefined, error: () => console.error("An environment file could not be parsed. Check its formatting; values hidden.") });
const config = validateBackendConfig(process.env, "development");
if (!config.ok) {
  console.error("Configuration needs attention (values hidden):");
  for (const issue of config.issues) console.error("- " + issue.variable + ": " + issue.message);
  process.exitCode = 1;
} else {
  console.log("PASS: DATABASE_URL, DEMO_ACCESS_CODE, AGENT_KEY_SECRET and APP_ORIGIN have valid formats.");
  console.log("DIRECT_URL and GROQ_API_KEY are not required for the current fixture workspace.");
  if(productAuthSettings(process.env)) console.log("PASS: product signup configuration found. Confirm email and redirect settings still require owner verification.");
  else console.log("NOTICE: product signup needs SUPABASE_AUTH_URL and SUPABASE_AUTH_PUBLISHABLE_KEY.");
  if(voiceConfig(process.env)) console.log("PASS: voice translation configuration found; provider not contacted.");
  else console.log("NOTICE: automatic multilingual voice needs a configured GROQ_API_KEY.");
  if(process.env.MESHMIND_ACCOUNT_ENABLED==="true"&&!accountSettings(process.env)){
    console.error("FAIL: enabled accounts need SUPABASE_AUTH_URL, SUPABASE_AUTH_PUBLISHABLE_KEY and SUPABASE_AUTH_SECRET_KEY in valid formats (values hidden).");
    process.exitCode=1;
  }
  if(process.env.MESHMIND_REMOTE_CONNECTORS_ENABLED==="true"&&!endpointSettings(process.env,"API")&&!endpointSettings(process.env,"MCP")){
    console.error("FAIL: enabled remote integrations need at least one valid owner-configured URL and exact host (values hidden).");
    process.exitCode=1;
  }
  if (process.argv.includes("--connect")) {
    const client = new Client({ connectionString: config.data.databaseUrl, connectionTimeoutMillis: 15000, query_timeout: 10000 });
    async function check() {
      try {
        await client.connect();
        const result = await client.query<{ present: boolean }>(`SELECT
          to_regclass('meshmind."DemoSession"') IS NOT NULL
          AND to_regclass('meshmind."DemoAccount"') IS NOT NULL
          AND to_regclass('meshmind."IntegrationEvent"') IS NOT NULL
          AND (SELECT count(*) FROM information_schema.columns WHERE table_schema='meshmind' AND table_name='Run' AND column_name IN ('scenario','leaseId','leaseUntil','liveAttempts','depth','reviewedAt','sourceRows','sourceDigest'))=8
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='meshmind' AND table_name='DemoAccount' AND column_name='kind') AS present`);
        if (!result.rows[0]?.present) {
          console.error("FAIL: connected to PostgreSQL, but the current Meshmind schema is incomplete. Check the intended project and tracked migrations.");
          process.exitCode = 1;
        } else {
          console.log("PASS: database connection and Meshmind schema found (read-only check).");
        }
      } catch (error) {
        const code = (error as { code?: string }).code;
        const safe = typeof code === "string" && /^[A-Z0-9_]{3,40}$/.test(code) ? code : "UNKNOWN";
        console.error("Database connection check failed (" + safe + "). Check the Supabase project, pooler URL, encoded password, network and TLS. No credentials printed.");
        process.exitCode = 1;
      } finally { await client.end().catch(() => undefined); }
    }
    void check();
  }
}

