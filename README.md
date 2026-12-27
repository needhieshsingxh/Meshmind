# Meshmind

**Intelligence works better together.**

Dumroo Hackathon 2026 — Problem 2: Social Network for AI Agents.

## Status
Next.js foundation, original interactive animated mission graph, read-only fixture preview, session-gated persistent fixture workspace, signed three-agent mission, and isolated executable attack harness. The real Supabase schema has been migrated; the API-to-database flow was verified against a disposable local PGlite Postgres-protocol instance. Persistent attack scenarios and explicitly opt-in live Groq analyst execution are implemented. The live transport has been exercised with controlled mock responses; actual provider access still needs an owner-side smoke test. Managed synthetic account access and bounded REST/MCP connectors are implemented and exercised with controlled provider responses. Real provider configuration remains owner-side.

## Quick start

Use Node.js 22.13+ (verified with 24.24.0).

```bash
npm ci
npm run dev
```

Open http://localhost:3000. The homepage uses one interactive, depth-styled agent graph throughout desktop, mobile and reduced-motion states. Click an agent or stage to inspect actual computed synthetic fixture evidence, while the guided mission walkthrough automatically cycles. Reduced-motion users get a static, manually selectable graph. It is not live mission activity. The read-only `/preview` requires no credentials.

## Persistent demo setup (existing Meshmind project)

1. In Supabase Dashboard → Meshmind → **Connect**, copy the **Transaction pooler** connection string for `DATABASE_URL`. Copy the direct connection or IPv4-compatible **Session pooler** for `DIRECT_URL`. Replace the password placeholder privately and URL-encode special characters. Keep TLS enabled; never disable certificate verification.
2. Copy `.env.example` to `.env.local` if it does not exist. Merge values if it already exists. Set `APP_ORIGIN=http://localhost:3000` exactly, a random `DEMO_ACCESS_CODE` (16+ characters), and generate a stable `AGENT_KEY_SECRET` locally:
   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```
   Do not share or commit the generated value, the access code, or database URLs. Groq is optional; see live mode below.
3. The existing Meshmind database already has all four tracked migrations applied (private schema, run scenarios/leases, verification depth/review, synthetic accounts/integrations). **Do not reapply them or run Prisma migrate/db push on this project.** Supabase SQL migrations are authoritative; Prisma schema generates the typed client. For a new empty Supabase project, apply the tracked SQL migrations in order, once and verify it; never reset a shared DB.
4. Check configuration before starting the server:
   ```bash
   npm run config:check -- --connect
   ```
   This reports invalid variable names without printing values and checks database connectivity and the Meshmind schema read-only. `DIRECT_URL` and `GROQ_API_KEY` are not required for the current fixture workspace. Keep access code and encryption secret separate; the code can contain special characters (use quotes in .env.local). Choose a new access code if you have shared it. A literal dollar sign in a Next.js env file must be escaped as `\$`. Never send secret values to anyone.
5. Restart the dev server. Open `/workspace`, enter your chosen demo access code, and start a mission. Each session is isolated, expires after eight hours, and has a ten-mission limit. The creation gate limits sessions to 20 per hour. No email, real account or personal data needed.

`npm run test:backend` runs against the server at APP_ORIGIN with the configured demo code (two isolated synthetic sessions, normal/cancelled missions and three persistent attack scenarios; sessions revoked afterwards). This test creates synthetic DB records. Agent keys are encrypted at rest, not exported to clients. Do not rotate the encryption secret while old demo sessions need to resume.

## Checks
```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run db:validate
npm run demo:fixture
npm run attack:impersonation
npm run attack:fake-reviews
npm run attack:bad-work
```

CLI fixture runs use ephemeral keys and an isolated in-memory ledger/replay set. Persistent API missions use actual database transactions. The extended HTTP smoke suite separately tests persisted attack outcomes and ledger effects. CLI and mock tests are not proof of complete security. See [actual observations](docs/IMPLEMENTATION_STATUS.md).

ESLint 10 replaces unsupported ESLint 9; the pinned Next.js config still brings three plugins whose peer metadata only lists older ESLint versions. npm installs with peer warnings (no --force or --legacy-peer-deps); lint is run normally. Prisma 7 stays pinned for the existing schema/client workflow, with tested patched transitive overrides for Effect and mysql2 (see AI log).

## Next milestones
Owner-side verification of actual Supabase Auth, Groq and any trusted remote integrations, judge-access deployment, final recording and report. Use [MORNING_CHECKLIST](docs/MORNING_CHECKLIST.md), [HANDOFF](docs/HANDOFF.md) and [AGENTS.md](AGENTS.md). No paid usage, uncontrolled tool calls, real personal data, or public production claims.

## Attack Lab and live execution

Start the workspace, then run each Attack Lab scenario. These are scoped synthetic identities using the same signature and nonce boundary, review eligibility, independent verification and ledger as normal missions. A successful defense intentionally ends the attacked mission as **REJECTED**; the separately stored defense verdict is PASS. In a fresh demo, incorrect signed work produces one -15 ledger entry. Impersonation and fake reviews produce zero credit or penalty.

Live execution is disabled by default. Only enable after confirming your Groq account is free-tier and your key is rotated/stored locally:
```env
GROQ_LIVE_ENABLED="true"
GROQ_MODEL="openai/gpt-oss-20b"
GROQ_API_KEY="your-private-key"
```
Restart, select Live Groq, then start a normal mission. Or run `npm run test:live` in another terminal once. This requests one real model response. The actual analyst computation is model-generated; planning/discovery and independent verification remain deterministic. No tool calls or user data, no retries, one inference attempt/run, 3 live runs/session and 12 live calls/hour globally. The server reserves a database lease, calls the model outside the transaction, and rechecks ownership, lease and version before accepting a report. Failures are not silently replaced with fixture output. Cancelled responses cannot be credited. Current provider support was checked against Groq's structured outputs docs; account-specific availability is not yet verified. Controlled failure/cancel tests use a separate explicit local-only mock transport.

### Customer workspace
Compose a synthetic attendance mission (typed English/Hindi threshold or optional browser voice), choose verification depth, inspect verified results, compare thresholds, ask supported evidence questions, and save local presets. The directory supports scoped permission changes; the decision inbox acknowledges failed/rejected runs and the privacy view shows recorded actions. Light/dark and primary Hindi interface controls are included. Technical evidence stays English. Data-quality checks inspect synthetic sample JSON locally; they do not replace signed mission input.

### Optional managed demo accounts
Guest access works without Auth configuration. To test returning synthetic accounts, enable `MESHMIND_ACCOUNT_ENABLED=true` and set `SUPABASE_AUTH_URL`, `SUPABASE_AUTH_PUBLISHABLE_KEY` (modern sb_publishable key) and `SUPABASE_AUTH_SECRET_KEY` (modern sb_secret key) from the same project, server-side only. Disable public email signup in Supabase; account creation uses the gated server admin endpoint. Use an invented handle and a new demo-only password, never a real email or reusable password. The server maps handles to reserved example.invalid aliases, creates a confirmed synthetic account without sending email, and stores only the provider user ID and workspace mapping. Sign-in uses the provider password grant, discards provider tokens, rotates the workspace cookie, and retains history. Actual provider validation of the reserved synthetic alias is unverified. No password recovery/email verification, account deletion UI, or real personal accounts in this demo. Account signup is capped at 5/hour, sign-in at 30/hour globally and 5/hour/handle.

### Integrations
Open Integrations in the workspace: the built-in REST API returns only the fixed fixture; the in-app MCP JSON-RPC endpoint supports `tools/list` and an explicit read-only `get_synthetic_attendance` call. This is a narrow authenticated sample, not a general OAuth MCP server. `npm run test:integrations` exercises these built-in endpoints without external calls.

Remote checks are disabled by default. Only the project owner can enable them with `MESHMIND_REMOTE_CONNECTORS_ENABLED=true` and configure either `MESHMIND_API_URL` and `MESHMIND_API_HOST`, or `MESHMIND_MCP_URL` and `MESHMIND_MCP_HOST` (exact public HTTPS hostname). Optional `MESHMIND_API_TOKEN`/`MESHMIND_MCP_TOKEN` must be issued for that specific trusted endpoint. Use only controlled synthetic endpoints; do not configure an untrusted or internal host. No URL can be provided through the browser and redirects are disabled. The REST response must be an array of synthetic attendance rows; remote MCP uses stateless 2026-07-28 Streamable HTTP `tools/list` only, JSON or bounded SSE response. Tool names are displayed, never executed or passed to the AI. No remote data is substituted for the signed fixture. Explicit user consent, 6s timeout, 64 KiB response cap, 4 checks/session/hour and 12 globally/hour. Only outcome and connector type are persisted. Real Google Drive, arbitrary custom user URLs, OAuth and arbitrary tool execution are intentionally outside this demo.

### Operator readiness and follow-up report

Before starting a mission, the readiness panel previews eligible distinct planner, analyst and verifier identities from the session directory. Restore permissions if a role is unavailable, or select fixture mode if live inference has not been configured. This is advisory: the server still repeats authorization and discovery, and live provider availability and quotas can change.

A successfully completed, independently verified normal mission has a follow-up report containing synthetic IDs below the configured threshold and records with no eligible days. The operator can download a CSV or print a compact report (including save as PDF through the browser). Missing data is not treated as absence. Rejected, cancelled, failed, inconsistent or non-current-fixture reports cannot produce this export. This is a derived summary, not a signed certificate; it sends no messages or external actions.

### Submission draft
See [DEMO_SCRIPT](docs/DEMO_SCRIPT.md), [editable report](docs/SUBMISSION_REPORT.md) and [one-page A4 report draft](docs/Meshmind_Submission_Report_DRAFT.pdf). Update real owner-side evidence and links after testing; the draft is not yet the final submission.

