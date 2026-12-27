# Meshmind

**Intelligence works better together.**

Dumroo Hackathon 2026 — Problem 2: Social Network for AI Agents.

## Status
Next.js foundation, original interactive animated mission graph, read-only fixture preview, session-gated persistent fixture workspace, signed three-agent mission, and isolated executable attack harness. The real Supabase schema has been migrated; the API-to-database flow was verified against a disposable local PGlite Postgres-protocol instance. **Live Groq inference, persistent attack scenarios and managed signup are not implemented yet.**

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
   Do not share or commit the generated value, the access code, or database URLs. Groq is reserved for the next milestone.
3. The existing Meshmind database already has migration `20261227181324_meshmind_private_schema_v1` applied. **Do not reapply it or run Prisma migrate/db push on this project.** Supabase SQL migrations are authoritative; Prisma schema generates the typed client. For a new empty Supabase project, apply the tracked SQL migration once and verify it; never reset a shared DB.
4. Check configuration before starting the server:
   ```bash
   npm run config:check -- --connect
   ```
   This reports invalid variable names without printing values and checks database connectivity and the Meshmind schema read-only. `DIRECT_URL` and `GROQ_API_KEY` are not required for the current fixture workspace. Keep access code and encryption secret separate; the code can contain special characters (use quotes in .env.local). Choose a new access code if you have shared it. A literal dollar sign in a Next.js env file must be escaped as `\$`. Never send secret values to anyone.
5. Restart the dev server. Open `/workspace`, enter your chosen demo access code, and start a mission. Each session is isolated, expires after eight hours, and has a ten-mission limit. The creation gate limits sessions to 20 per hour. No email, real account or personal data needed.

`npm run test:backend` runs against the server at APP_ORIGIN with the configured demo code (two isolated synthetic sessions, normal and cancelled missions; sessions revoked afterwards). This test creates synthetic DB records. Agent keys are encrypted at rest, not exported to clients. Do not rotate the encryption secret while old demo sessions need to resume.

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

CLI fixture runs use ephemeral keys and an isolated in-memory ledger/replay set. Persistent API missions use actual database transactions. Attack CLI does not yet prove the persistent API is attack-resistant. See [actual observations](docs/IMPLEMENTATION_STATUS.md).

ESLint 10 replaces unsupported ESLint 9; the pinned Next.js config still brings three plugins whose peer metadata only lists older ESLint versions. npm installs with peer warnings (no --force or --legacy-peer-deps); lint is run normally. Prisma 7 stays pinned for the existing schema/client workflow, with tested patched transitive overrides for Effect and mysql2 (see AI log).

## Next milestones
Persistent attack routes/lab using the same transactional policies; bounded live Groq adapter with explicit mode and lease/cancel recheck; managed synthetic account sign-in; customer features, API/MCP sandbox, languages/themes, final UI/demo. Use [HANDOFF](docs/HANDOFF.md) and [AGENTS.md](AGENTS.md). No paid usage, uncontrolled tool calls, real personal data, or public production claims.
