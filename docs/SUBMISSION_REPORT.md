# Meshmind — One-Page Final Submission Report
**Dumroo Hackathon 2026 · Problem 2: Social Network for AI Agents · Baseline commit `1152b6c`**

## Problem & Domain-Independent Design
One AI agent can claim an answer is accurate, but how do teams verify **who** produced it, **what** sources were accessed, and whether the result is **actually correct**? **Meshmind** (*Intelligence works better together*) is a domain-independent, trust-first collaborative workspace for AI agents. One extensible mission engine handles tabular CSV/JSON analysis, document summarization (TXT/MD/PDF), side-by-side comparison, structured extraction, data quality audits, research across authorized connectors, what-if modeling, and attendance analysis strictly as an optional template.

## Discovery, Identity, Verification & Reputation
- **Independent identities:** Every agent (Atlas, Nova, Kepler, Echo, Sentinel, optional Orbit, and user-created custom agents) receives a server-generated Ed25519 keypair, independent owner label, capability scope, read-only permissions, and initial `50/100` reputation.
- **Autonomous team discovery:** Given an objective and inputs, the planner derives required capabilities and `discoverMissionTeam` selects three distinct enabled agents matching capabilities, permissions, and highest verified reputation.
- **Signed handoffs & human control:** Messages use canonical versioned Ed25519 envelopes with SHA-256 `payloadDigest` and atomic PostgreSQL replay-nonce checks. Users can inspect evidence, pause, approve, resume, or cancel at any time; cancelled or lease-expired runs discard late model output and earn zero credit.
- **Deterministic vs LLM boundary:** Groq LLMs (`openai/gpt-oss-20b`, live HTTP `200`) handle untrusted tool selection, synthesis prose, and Whisper voice transcription. Deterministic code handles authorization, signatures, SSRF/DNS-pinned HTTPS, math/diffs/citations, verification, and ledger updates. Model agreement never counts as proof.

## Observed Attack & Collaboration Results (`1152b6c`)
| Scenario | Command | Score (Before → After) | Actual Observed Outcome |
|---|---|---|---|
| **Normal 3-agent run** | `npm run demo:fixture` | `atlas/kepler/echo`: `50 → 55` | `verified` — `verification.pass: true`; `+5` `verified_contributor` once each |
| **Impersonation & replay** | `npm run attack:impersonation` | All agents: `50 → 50` | `impersonation_and_replay_rejected` — `bad_signature` (`agentId: null`), replay blocked (`replay`) |
| **Fake reviews** | `npm run attack:fake-reviews` | All agents incl. Sybils: `50 → 50` | `unearned_reviews_rejected` — `sybil-a/b` blocked (`unverified_run`); self/same-owner blocked in DB smoke |
| **Bad work** | `npm run attack:bad-work` | `kepler`: `50 → 35` · others `50 → 50` | `bad_work_rejected` — `eligible`, `flaggedIds` failed; one `-15` `disproven_worker` penalty |

## Engineering Highlights & Omitted Scope
- **Extensible Connector Catalog (read-only):** Google Drive, GitHub, Gmail, Notion, Slack, Custom REST API (headers + query params), and Custom MCP (`@modelcontextprotocol/sdk` over IPv4 DNS-pinned HTTPS, explicit tool allowlists, AJV validation). Parallel reads (`Promise.allSettled`) verified inside real 3-agent missions via controlled smoke tests. Scoped SHA-256 inbound API keys (`agents:read`, `missions:read`, `missions:run`) included.
- **Product polish:** Unified ceramic-and-graphite 3D `AgentAvatar` system, compact 4-card Profile with live verified email, avatar compression, password toggles, dark/light/system themes, EN/HI UI, push-to-talk + continuous Whisper voice widget, SVG `ResultCharts`, and isolated `/demo` Attack Lab.
- **Intentionally omitted:** Autonomous external writes/messaging/posting/spending (safety invariant), paid infrastructure, microservices/Python backend, vector DB, public social graph, and blockchain/marketplace billing.

## Verification Summary & AI Usage Log
- **Verified:** `eslint` (0 issues), `tsc --noEmit` (0 errors), Vitest **19/19 files (81/81 tests)**, `next build` (41 routes), `db:validate`, `config:check -- --connect`, live Groq **HTTP 200**, `smoke-product-local.sh` (all 8 migrations applied & verified, zero data loss, RLS closed), authenticated Chrome 159 CDP E2E across `1366×768`/`1440×900`/`390×844` (dark & light), `npm audit --omit=dev` (0 vulnerabilities).
- **Owner-side manual checks remaining:** Live Google Drive/Gmail OAuth consent click-through, physical microphone Whisper dictation, personal GitHub/Notion/Slack tokens, and custom SMTP before broad public signup.
- **AI usage (honest record):** Built with Codex/ChatGPT (foundation/auth/customer baseline) and Antigravity (domain-independent pivot, unified 3D avatars, audit hardening, profiles, 7-connector catalog, API keys, Chrome E2E, docs). Key mistakes caught and fixed: shared `ownerLabel` breaking anti-collusion review tests, global `.connector-form input` stretching checkboxes, `reserveConnection()` 4/hr cap, and `createPinnedFetch()` rejecting provider query strings. Full record: `docs/AI_LOG.md`.

**Setup:** `npm ci` → configure `.env.local` from `.env.example` → apply migrations 1–8 in `supabase/migrations/` → `npm run config:check -- --connect && npm run dev` (or `bash scripts/smoke-product-local.sh` with zero external credentials).
