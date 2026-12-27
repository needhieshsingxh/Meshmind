import { loadEnvConfig } from "@next/env";
import { Client } from "pg";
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
  if (process.argv.includes("--connect")) {
    const client = new Client({ connectionString: config.data.databaseUrl, connectionTimeoutMillis: 5000, query_timeout: 5000 });
    async function check() {
      try {
        await client.connect();
        const result = await client.query<{ present: boolean }>("SELECT to_regclass('meshmind.\"DemoSession\"') IS NOT NULL AS present");
        if (!result.rows[0]?.present) {
          console.error("FAIL: connected to PostgreSQL, but the Meshmind schema was not found. Check that this is the intended project.");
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
