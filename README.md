# Meshmind

**Intelligence works better together.**

Dumroo Hackathon 2026 — Problem 2: Social Network for AI Agents.

## Status
Meshmind is a product-first attendance intelligence workspace with verified Supabase email/password accounts, private run history, pseudonymous customer datasets and signed three-agent missions. The separate judge demo uses only synthetic records and includes three executable security scenarios. Normal execution is a deterministic calculation with independent verification; optional live Groq analyst execution is explicit. Customer REST/MCP import and multilingual voice are bounded and manually initiated. See implementation status for actual testing and remaining provider checks.

## Quick start
Use Node.js 22.13+ (verified with 24.24.0).

```bash
npm ci
npm run config:check -- --connect
npm run dev
```

Open http://localhost:3000. The primary actions are Create an account and Sign in. `/demo` is the separate judge walkthrough (access code by default; optional rate-limited one-click guest admission). `/preview` is read-only sample evidence. The original animated graph is illustrative, not live mission activity, and respects reduced motion.

## Configure the application

1. In Supabase Dashboard → Meshmind → **Connect**, use the **Transaction pooler** for DATABASE_URL and the direct connection or IPv4 Session pooler for DIRECT_URL. URL-encode the actual database password privately and retain TLS verification.
2. Merge missing values from `.env.example` into your existing env file, preserving existing values and AGENT_KEY_SECRET. Set APP_ORIGIN exactly to the local/deployed origin, and generate a stable 32-byte base64url AGENT_KEY_SECRET if starting fresh. DEMO_ACCESS_CODE must be at least 16 characters. Never commit database URLs, keys, access codes or passwords.
3. Apply all tracked Supabase SQL migrations to a **new** database, once in order. Existing Meshmind uses the tracked Supabase migrations; do not reapply them, reset or use Prisma db push. The customer migration adds account kind and immutable per-run source rows/digest without deleting existing data.
4. For real product accounts, set SUPABASE_AUTH_URL and SUPABASE_AUTH_PUBLISHABLE_KEY (modern sb_publishable key) from the same project. No admin secret is required. In Supabase Auth, enable email/password signup and Confirm email; add APP_ORIGIN/auth/confirmed to allowed redirect URLs and set the proper Site URL. Actual delivery to public users may require custom SMTP; built-in email delivery is limited. Users confirm email, return to sign in, and keep their own history. No provider session tokens are retained by Meshmind. Password reset and account deletion UI are not yet implemented.
5. Configure GROQ_API_KEY privately for recorded multilingual translation. GROQ_VOICE_ENABLED=true enables it without enabling the optional live analyst. Set GROQ_LIVE_ENABLED=true only if free-tier account availability is confirmed. Set MESHMIND_PUBLIC_DEMO_ENABLED=true only for code-free judge access; quotas still apply.
6. Restart the server. Run the configuration check again. Do not share actual keys or rotate AGENT_KEY_SECRET while existing workspaces need to resume.

### Real customer workflow
Sign up and verify email; sign in, import a CSV or JSON dataset (maximum 100 rows). CSV format:
```csv
id,attended,eligible
S-001,4,10
S-002,8,10
```
Use pseudonymous IDs only; never upload names, email or real identifiers. Keep the identity mapping outside Meshmind. Check the result, set a threshold or dictate a command, choose verification depth, and start. The snapshot is persisted in the private workspace and its digest is bound to delegation. Independent checks, follow-up summary, threshold comparisons, Q&A and exports use this run's data. Customer data is never substituted with a fixture; demo cannot access customer accounts, and attacks are guest-only. Product supports attendance analysis, not arbitrary tasks. No automated messages or decisions about students.

### Judge workflow
Open /demo, launch an isolated synthetic guest, run the normal mission and Attack Lab. Reset demo creates a clean guest and revokes the old session; old data is not deleted. Existing product accounts cannot reset through this route. Demo access retains the 8-hour expiry and 10-mission limit, with global admission quotas. `npm run test:backend` creates test guest records and revokes sessions afterward.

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
Owner-side verification of actual Supabase Auth, Groq and any trusted remote integrations, judge-access deployment, final recording and report. Use [MORNING_CHECKLIST](docs/MORNING_CHECKLIST.md), [HANDOFF](docs/HANDOFF.md) and [AGENTS.md](AGENTS.md). No paid usage, uncontrolled tool calls, identifiable student records, or public production claims.

## Attack Lab and live execution

Start the workspace, then run each Attack Lab scenario. These are scoped synthetic identities using the same signature and nonce boundary, review eligibility, independent verification and ledger as normal missions. A successful defense intentionally ends the attacked mission as **REJECTED**; the separately stored defense verdict is PASS. In a fresh demo, incorrect signed work produces one -15 ledger entry. Impersonation and fake reviews produce zero credit or penalty.

Live execution is disabled by default. Only enable after confirming your Groq account is free-tier and your key is rotated/stored locally:
```env
GROQ_LIVE_ENABLED="true"
GROQ_MODEL="openai/gpt-oss-20b"
GROQ_API_KEY="your-private-key"
```
Restart, select Live Groq, then start a normal mission. Or run `npm run test:live` in another terminal once. This requests one real model response. The actual analyst computation is model-generated; planning/discovery and independent verification remain deterministic. No autonomous tool calls; customer rows sent only on explicit live execution consent, no retries, one inference attempt/run, 3 live runs/session and 12 live calls/hour globally. The server reserves a database lease, calls the model outside the transaction, and rechecks ownership, lease and version before accepting a report. Failures are not silently replaced with fixture output. Cancelled responses cannot be credited. Current provider support was checked against Groq's structured outputs docs; account-specific availability is not yet verified. Controlled failure/cancel tests use a separate explicit local-only mock transport.

### Customer tools
What-if threshold analysis, supported evidence-based follow-up Q&A, reusable mission presets, data validation, decision inbox, execution depth, scoped privacy and contextual help work on verified attendance. Presets are browser-local and contain configuration only, not customer records. English/Hindi covers primary controls; technical evidence and some notices remain English.
Voice uses MediaRecorder with user permission, an 18-second cap and a 2 MB server cap; the fixed Groq Whisper translation endpoint detects supported languages and returns English text for review. Recording is not saved by the app, and the user must start a mission manually. If Groq is not configured, English/Hindi browser recognition is a fallback, not automatic multilingual recognition.

### Integrations
Authenticated product users can enter trusted public HTTPS REST or MCP URLs and optional scoped bearer tokens. A real REST request imports schema-validated attendance rows. MCP supports 2026-07-28 stateless HTTP tool discovery and only manually selected tools declaring read-only with no required arguments. Their annotation is not a guarantee; use trusted servers. Returned attendance data must pass the same validation and the user must select it before execution. Credentials are not saved or sent to the AI. Public IPv4 DNS checked and pinned, no redirects, endpoint URL credentials, query strings, arbitrary ports or internal addresses; TLS and response/time limits enforced. No OAuth, Google Drive, generic MCP tools, autonomous external actions, persistent credential vault, or user-selectable LLM API providers.
Demo integration cards expose built-in REST and MCP, plus optional owner-configured synthetic remote checks as before. `npm run test:integrations` checks built-ins. `bash scripts/smoke-product-local.sh` after a build covers product integration against a disposable local database and controlled provider mocks, not real external provider availability.

### Operator readiness and follow-up report

Before starting a mission, the readiness panel previews eligible distinct planner, analyst and verifier identities from the session directory. Restore permissions if a role is unavailable, or select fixture mode if live inference has not been configured. This is advisory: the server still repeats authorization and discovery, and live provider availability and quotas can change.

A successfully completed, independently verified normal mission has a follow-up report containing pseudonymous IDs below the configured threshold and records with no eligible days. The operator can download a CSV or print a compact report (including save as PDF through the browser). Missing data is not treated as absence. Rejected, cancelled, failed, inconsistent or inconsistent-source reports cannot produce this export. This is a derived summary, not a signed certificate; it sends no messages or external actions.

### Submission draft
See [DEMO_SCRIPT](docs/DEMO_SCRIPT.md), [editable report](docs/SUBMISSION_REPORT.md) and [one-page A4 report draft](docs/Meshmind_Submission_Report_DRAFT.pdf). Update real owner-side evidence and links after testing; the draft is not yet the final submission.


