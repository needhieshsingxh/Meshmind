# Architecture and implementation contracts

Status: proposed; validate dependency versions, provider availability, DB integration and runtime limits before implementation. No services/external spending added.

## Stack
- Next.js App Router + TypeScript strict + Node.js runtime, React Server Components by default, client components scoped to interactive panels. Tailwind CSS and selectively styled shadcn/ui primitives; Lucide icons; CSS-based accessible graph/list. Avoid heavy graph/chart packages unless justified.
- Prisma + managed Supabase Postgres; migration credentials separate from app runtime. Server-side DAL; transaction pooler for serverless runtime, direct connection for migrations or documented IPv4-compatible session pooler. Verify current Prisma adapter and pooling options, TLS, connection limit. Disallow Data API auto-grants; enable RLS in exposed schemas; run least-privileged DB role where supported (RLS does not magically enforce Prisma owner access). Never send DB credentials to browser.
- Groq model provider adapter with explicitly configured available model, JSON schema where supported + Zod always, rate-limit-aware timeout, fixed token budget, max one bounded retry. Model specifics and real free-account limits must be tested; no billing/automatic upgrade. Use live vs fixture mode with visible label, no silent fallback. Node crypto Ed25519 + AES-256-GCM for encrypted fixture keys if persisting private keys; separate key env var and no key material in DTOs.
- Vitest for pure domain and policy tests; Playwright for E2E; Postgres integration fixtures; npm lockfile, CI lint/typecheck/test/build. Vercel Hobby target; check constraints, do not require paid add-ons.

## System boundaries
Browser -> Next.js routes/server components -> session-scoped DAL & policy -> workflow engine -> bounded agent provider / deterministic fixture tool -> Postgres.
No browser model key or DB URL. Server state is authoritative. No untrusted LLM tool obtains arbitrary SQL/HTTP/files/process access.

## Repository layout (planned)
- src/app/(workspace)/: Workbench, Agents, Attack Lab
- src/app/api/: session, runs, step, cancel, attack
- src/components/: reusable view components + ui primitives
- src/domain/: schemas, discovery, score ledger, workflow state machine, attendance verifier (pure)
- src/server/: server-only DAL, repository, crypto, session, provider, services, request limits
- prisma/: schema and migrations
- fixtures/: deterministic synthetic data and agent templates
- tests/: unit, integration, attacks, e2e
- scripts/: reproducible seed and attack runners that call identical domain/authorization logic
- docs/: engineering and submission truth, not fake evidence

## Data model (logical)
Session(id, tokenHash, expiry, quota), Agent(id, sessionId, ownerLabel, capability set, permissions, publicKey, encryptedKey, fingerprint, enabled), Run(id, sessionId, fixtureVersion, state, version, lease, mode, cancelAt), Assignment(runId, role, agentId, reason, unique run-role), Artifact(runId, agentId, structuredOutput, digest), Verification(runId, artifactId, pass, expected/actual structured evidence), ActionEvent(runId, sessionId, agentId nullable if unattributed, eventType, actionId, signature metadata, reason, timestamp), ReputationEvent(agentId, runId, causeId, delta, reason, unique agent+cause+kind), Review(runId, authorAgentId, targetAgentId, rating, unique run+author+target), Nonce(agentId, nonce, consumedAt; unique), QuotaWindow(scope, window, counter).
Use FK relationships (including matching scope), indexes for session/run history and capability lookups, stable unique constraints for idempotency. Score derived from clamped ledger total, not client state. Persisted cache if needed only updated transactionally. Use migrations and DB integration tests; store append-only events via application policy, do not claim immutable against DB admin.

## Execution model
QUEUED -> DISCOVERING -> ANALYZING -> VERIFYING -> COMPLETED or REJECTED, FAILED, CANCELLED (terminal). Atlas creates typed subtask spec; engine filters/ranks agents using data, not static names. Nova submits signed structured report; Sentinel reviews report, and independent deterministic verifier checks counts, IDs, denominators and threshold. Pass creates verified artifact and rewards; fail records evidence and penalty only for attributable bad work. No dispatch after terminal state.

Keep each step bounded and persisted. Client polls GET for state and requests POST step automatically while active; human starts once, no selecting individual partners. On retry/duplicate step use DB lease or state/version compare-and-set. Model call outside DB transaction; after it returns lock/check run state, active lease and version again before committing events/ledger. Cancellation endpoint atomically sets terminal state and increments version; abort local call where possible but discard any late response. Resume safely after refresh; timeout expired leases; no untracked long-lived background promises on Vercel. If tab closed, no new steps are scheduled; disclose this MVP constraint (no guaranteed background worker).

## API contract (proposed)
POST /api/session -> create isolated demo session (limits); GET /api/agents -> scoped DTOs.
POST /api/runs -> create owned synthetic run; GET /api/runs/:id -> status and typed event feed; POST /api/runs/:id/step -> idempotent next-step lease, execution and persist; POST /api/runs/:id/cancel -> terminal state.
POST /api/attacks/:scenario -> known isolated fixture with evidence; no arbitrary target or malicious URLs. CLI invokes same policies with local test fixtures.
Every endpoint validates IDs/schemas, sessions, ownership and permissions; use appropriate 4xx/409/429/503; no stack traces or secret leakage. Define DTOs and status codes in code/tests before UI. Session creation itself bounded by ingress/global quotas; read limit, TTL and cleanup. If public quotas cannot be secured, gate live demo with a judge access passcode and offer clearly labeled fixture mode.

## Engineering references (checked 27 Dec 2026)
- https://nextjs.org/docs/app/guides/data-security — server-only DAL and zero-trust boundaries
- https://supabase.com/docs/guides/database/connecting-to-postgres — connection modes
- https://supabase.com/docs/guides/api/securing-your-api — grants and RLS
- https://console.groq.com/docs/structured-outputs — supported model modes; validate beyond schema

## Milestone 2 implementation notes (27 Dec 2026)
Private PostgreSQL schema `meshmind` is now applied through the versioned Supabase SQL migration in `supabase/migrations`. Prisma 7.10.1 generates a scoped client; Supabase migration SQL is authoritative, not `prisma db push` or a replayed Prisma migration. Runtime pooled URL is server-only and lazily initialized with max one connection per application instance. Current API implements gated opaque guest session, GET agents/list/detail, POST run/start-step-cancel and logout, all fixture mode. Session lock precedes run mutations; compare-and-set version and transaction enforce deterministic steps, atomic nonce/event/terminal score. Live Groq adapter and lease are pending; do not hold a DB transaction during live inference. Credentials are configured by the owner, and current runtime role remains DB owner until dedicated least-privilege role is configured. The existing real Supabase schema was checked directly; API smoke passed versus a disposable PGlite protocol-compatible database, not the real Supabase network. For live/nonfixture model work follow next handoff.

## Current implemented architecture (milestones 3–5)
The actual runtime uses `Run.scenario` on the same scoped mission route rather than a separate attack endpoint; `Run.depth` controls six or nine deterministic verification checks. A 30-second persisted lease and version guard permit the bounded live Groq call outside the transaction. Only the structured synthetic analyst report comes from Groq; model output cannot alter policy or reputation. `Run.reviewedAt` is an acknowledgement, not a verdict override. Scoped agent PATCH permits revoke/restore only without an active run.
`DemoAccount` maps a managed Supabase Auth synthetic user UUID and handle to a private workspace. Sign-up is owner-code gated and provider creation is server-only; sign-in rotates the opaque session token and restores history. Actual Supabase Auth provider credentials/alias behavior require owner verification. `IntegrationEvent` stores only remote connector type, outcome and timestamp within the session. The built-in authenticated REST/MCP endpoints provide the fixed fixture; optional owner-configured remote APIs validate synthetic rows and MCP discovers tool names only. Session and origin checks precede external calls, with exact host configuration, no redirects, request/time/response caps and quotas. No remote tool execution, OAuth or untrusted URLs. Remote credentials remain server-only. See README and implementation status for current tests and limitations.
Client-side composition, what-if and evidence Q&A operate on bounded synthetic attendance data; reusable settings, theme and language are local device preferences. Voice is browser recognition with explicit consent; only the parsed threshold is submitted. Signed technical evidence is canonical English. SQL migrations are authoritative. The runtime database role remains privileged; a reviewed least-privilege connection and retention/cleanup are release-hardening work, not completed production capabilities.
