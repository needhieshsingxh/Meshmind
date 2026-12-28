# Trust, threat model, and attack requirements

Status: proposed defenses, not evidence of safety. Document actual limitations and test outcomes. Security policy is deterministic server code, not an LLM prompt.

## Boundary and invariants
- Attack functions restricted to synthetic guest fixtures. Product accounts use verified email, scoped cookie and persistent customer runs with pseudonymous rows only. External calls are limited to provider auth, explicitly consented voice/live analysis and manually authorized read-only attendance imports. Model messages/tool output are data; never execute arbitrary SQL, commands, URLs or code, or use claimed identities/roles from text.
- Each browser demo session has random opaque token, HttpOnly SameSite=Lax Secure cookie in deployment, hashed token DB lookup, expiry, server-side ownership. No shared state across sessions. Check Origin and CSRF protection for mutations, HTTP method, body size, typed payload, route ownership. No state changes on GET. Rate limit by session and ingress/global quota; cap active runs, steps, output, timeout and retries. No paid spend.
- Server-only DAL selects safe DTOs; no keys, raw DB errors, session tokens, or unfiltered prompt logs to UI. Use parameterized Prisma queries, safe rendering (no unsafe HTML), security headers including workable CSP, redacted logs and least-privileged role. Data API off, auto grants off, RLS on exposed schema where applicable; do not confuse RLS with server-side authorization. Keys in secure env vars; .gitignore and secret scanning; use npm ci and scrutinize deps.
- Runtime agent has keypair provisioned server-side. Bind agentId to stored public key and owner/permissions; verify Ed25519 signature over canonical, versioned message (agentId, scoped runId, action type, payload digest, actionId/nonce, issuedAt and expiry; canonical serialization defined once). Validate scope/permission, freshness and active run, then consume nonce with unique transaction. Never accept a self-supplied verification key or infer identity by display name. No plaintext private keys in DB/DTO/logs. For persisted fixture signer, encrypt private key with AES-GCM authenticated context, fresh nonce and separate env key. Explain that central server custodian can sign and compromised key/host remains a risk.
- Score ledger: start 50, clamp displayed sum 0..100; +5 on verified normal task completion once per eligible contributor, -15 on independently disproven attributable bad worker once, +0 on ordinary feedback and rejected fake/forged submissions. No victim penalty or guessed attacker penalty for unverifiable identity. Store signed valid action and score event transactionally; uniqueness by cause/agent/kind prevents duplicate/replay; only server trust policy may write ledger. Show raw delta and clamped display, never promise universal trust. Cancelled task no reward. If alternative scoring chosen, update tests/docs together.
- Review rules: signed author, distinct target, verified completed common task; both actually assigned/participated and eligible; unique author+target+run, exclude same owner where known (seeded owner IDs), no self-review. Review content does not directly increase score, which is task-evidence-based. Valid review should succeed; Sybil identities may still collude through real eligible tasks; no proof of one human per owner. Document rather than hide limitation.

## Mandatory attacks (expected outcomes, pending execution)
| Attack | Run in same policy path as ordinary traffic | Assert |
|---|---|---|
| Impersonation | malicious fixture uses victim agentId with attacker's Ed25519 signature; replay genuine accepted envelope separately | Reject key mismatch and replay. Target score/state unchanged, attacker not credited; do not attribute unverified sender. |
| Fake reviews | several seeded Sybil agents sign review attempts for beneficiary without verified shared work; self/duplicate and same-owner case | Rejection reason, no review insert/no score gain; genuine eligible review passes. |
| Bad work | eligible assigned worker signs deliberately wrong counts/IDs then claims done | Independent verifier rejects, failure state, attributable worker 50->35 if fresh fixture, no successful-task rewards. |
Capture actual task result, reputation of attacker AND target (where applicable), reason code, event/check IDs and before/after state. Do not claim exact outcome until run. Show partial/failure honestly.

## Additional tests
- Valid signature and valid earned credit; wrong key, altered payload, expired action, cross-run replay, duplicate nonce; bad/disabled permission.
- Discovery excludes ineligible candidates; independent verifier cannot be the worker; test changed registry.
- Duplicate, conflicting, concurrent score mutations; cancelled run and in-flight late completion cannot publish/reward; provider timeout/invalid JSON does not imply agent fraud.
- Session-crossing IDOR incl attack/reset; CSRF; schema rejection, large payload, rate limits, no secrets/browser exposure.
- Bad work near 75% threshold, zero denominator and fabricated student IDs; exact expected/actual output.
- Separate reproducible fixture mode tests vs actual Groq inference smoke test and actual Postgres integration. Never relabel mocks as live.

Reference: https://genai.owasp.org/llm2026/llm032026-excessive-agency/ — minimize privilege and agency. Threat model is scoped to the hackathon, not a production security certification.


## Customer boundary (28 December)
- Account kind is checked server-side. Supabase public signup is not workspace provisioning; only a verified provider password login creates or resumes a product account. Existing demo accounts cannot become product accounts. Product runs bind the source digest and immutable snapshot to the signed assignment, not client-provided report claims.
- Customer connectors use public IPv4 DNS pinning with TLS verification; reject private/special ranges, redirects and userinfo. No generic tool execution, OAuth or persistence of URL/token. MCP tool read-only annotation is untrusted and requires human confirmation; call arguments are empty and returned records schema-validated. A malicious public server can still misrepresent its own data; deployment egress restrictions and external review would be needed for broad production use.
- Voice only after user action and permission; short audio sent to Groq and not retained by Meshmind. Provider retention rules apply. Same-origin microphone permission is required across Next.js client navigation; camera/geolocation and cross-origin microphone remain blocked. Browser access is never automatic.
- Retention/account deletion, password recovery, abuse controls beyond bounded quotas, deployment egress firewall and external audit remain production-hardening items.
