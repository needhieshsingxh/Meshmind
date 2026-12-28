# Architecture and implementation contracts

## Stack
- **Frontend/Backend**: Next.js 16 App Router (Node.js runtime), React 19, TypeScript strict mode, Tailwind CSS v4.
- **Persistence**: PostgreSQL (Supabase) via Prisma 7 (`@prisma/adapter-pg`), private closed `meshmind` schema with RLS enabled and zero public/anon/authenticated/service_role table grants.
- **Auth**: Supabase Auth email/password signup & login with email confirmation for `/workspace`; separate opaque hashed cookie sessions for `/demo`.
- **AI Runtime**: Groq official OpenAI-compatible Chat Completions with `tools` / `tool_choice: "auto"` and Whisper `/audio/translations` + `/audio/transcriptions`. Users may save their own encrypted Groq key & select a supported tool-calling model in Settings.
- **Integrations**: Official `@modelcontextprotocol/sdk` (`Client` + `StreamableHTTPClientTransport`) wrapped around a custom `createPinnedFetch` transport that enforces public HTTPS, IPv4 DNS pinning, SNI/TLS verification, zero redirects, byte caps, and timeouts.
- **Documents**: Safe bounded parsing for CSV (RFC-4180), JSON, TXT, Markdown, and server-side PDF extraction via `unpdf`.
- **Cryptography**: Ed25519 signed canonical JSON envelopes, SHA-256 payload digests, transactional replay nonces (`ConsumedNonce`), and AES-256-GCM authenticated encryption with distinct AAD contexts for agent keys (`meshmind-agent-v1:<session>:<agent>`), connection tokens (`conn:<session>:<conn>`), and user Groq keys (`provider:<session>:groq`).

## Execution & Orchestration Architecture
1. `POST /api/missions` validates objective, inputs, documents, and authorized connections via `planMissionObjective`. Disallowed actions (shell, SQL, contacting people, spending money) fail closed.
2. `QUEUED → DISCOVERING`: `discoverMissionTeam` selects 3 distinct enabled agents from the session registry matching required capability, permission, and highest reputation (deterministic ID tie-break). Planner signs `delegate` envelope.
3. `ANALYZING`: If `approvalRequired` is true, execution halts at `approvalState: "pending"` until human approves or rejects. Once approved, deterministic tools execute (`analyze_csv_table`, `summarize_document`, `compare_inputs`, `extract_structured`, `assess_data_quality`, `what_if_scenario`, `analyze_attendance_template`). In `live` mode, a persisted DB lease is acquired outside the DB transaction and `runGroqToolLoop` executes authorized tool calls within Fast (2 calls) / Balanced (4 calls) / Thorough (6 calls) budgets. Late/cancelled results are discarded via version + lease check.
4. `VERIFYING`: Deterministic `verifyMissionArtifact` independently recalculates numeric stats/what-if math/quality scores/attendance counts and checks cited quotes against source text. Verifier signs `verify_report` envelope.
5. Terminal state: `+5` transactional reputation credit per contributor once on `COMPLETED`, `-15` to disproven worker once on `REJECTED`. One genuine planner→specialist review (0 score impact).

## Additive Database Migration
Latest migration: `supabase/migrations/20261228103000_meshmind_general_missions.sql`.
Adds optional columns on `Agent` and `Run`, widens `Run_live_attempts` and `Run_lease_pair` for bounded tool loops (1–8 attempts), and creates 5 private RLS-protected tables: `Connection`, `ConnectionActivity`, `UserProviderKey`, `SavedMission`, `RunQaEntry`. Zero destructive changes to existing accounts or runs.
