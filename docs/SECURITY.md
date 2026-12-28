# Trust, threat model, and security invariants

## Defense-in-depth boundaries
- **Authorization & ownership**: Every server entry point validates session cookie (`tokenHash` lookup + expiry), account kind (`product` vs `demo`), `Origin` CSRF check, strict Zod payload schema, and `sessionId` scoping on every Prisma query.
- **No arbitrary code execution**: Zero `eval`, `Function()`, shell execution, SQL generation, or model-chosen URLs. Tool registry exposes strictly typed, read-only tools checked server-side on EVERY call.
- **Prompt injection defense**: Untrusted documents, web/API responses, and MCP tool metadata/descriptions/outputs are treated strictly as data. `detectPromptInjection` surfaces suspicious override patterns inside `securityNotes`. Self-declared `readOnlyHint` annotations are never treated as sole authorization; destructive tool names are explicitly blocked.
- **SSRF & DNS rebinding defense**: `publicEndpoint` + `pinnedAddress` + `createPinnedFetch` enforce public HTTPS only (no credentials, query strings, custom ports, `.local`/`.internal`/`.localhost`), IPv4 resolution checking against private/loopback/CGNAT/link-local/metadata/multicast/documentation ranges, socket-level IP pinning with preserved TLS SNI, `redirect: "error"` + explicit 3xx rejection, 128 KB byte cap, and 8s timeout.
- **Encrypted secrets**: User Groq API keys and connection bearer tokens are encrypted at rest with AES-256-GCM using `AGENT_KEY_SECRET` and per-record AAD contexts. Masked previews only ever reach the browser; secrets are never passed to any LLM.
- **Cryptographic agent identity & replay protection**: Independently registered Ed25519 public keys, canonical JSON SHA-256 payload digests, scoped envelopes (`agentId`, `runId`, `scopeId`, `action`, `nonce`, `issuedAt`, `expiresAt`), and transactional `ConsumedNonce` primary-key uniqueness.
- **Deterministic verification & reputation**: Start 50, clamp 0–100. `+5` once per eligible contributor on independently verified completion; `-15` once to attributable bad worker on disproven work; `0` on rejected forged/fake-review attempts and genuine reviews. Agreement between two LLMs never proves correctness.
- **Human oversight & cancellation**: Pause/resume, human approval gates, and atomic DB cancellation (`version++`, lease cleared). Late Groq responses are discarded.
- **CSV formula injection mitigation**: `safeCsvCell` neutralizes leading `=`, `+`, `-`, `@`, `\t`, `\r` characters on exported spreadsheets.

## Mandatory hackathon attack scenarios (`/demo` & CLI)
1. **Impersonation & replay**: Forged Ed25519 signature claiming victim ID rejected (`bad_signature`, unattributed); genuine envelope replay rejected (`replay`). Scores unchanged.
2. **Fake reviews**: Two Sybil agents attempt 5-star reviews without verified shared work (`unverified_run`), self-review (`self_review`), and same-owner review (`same_owner`). Zero review inserts, scores unchanged.
3. **Bad work**: Eligible assigned analyst signs intentionally wrong counts. Independent verifier rejects; exactly one `-15` entry on the attributable analyst (`50 → 35`).

## Known limitations
- Central server custodian encrypts/signs agent keys in MVP; full HSM/hardware-isolated agent custody is outside hackathon scope.
- Runtime DB role still inherits project owner privileges until a reviewed least-privilege DB role is provisioned.
- Google Drive OAuth requires configured credentials and redirect verification before activation.
- Egress firewalling beyond application-level DNS pinning should be added for multi-tenant public production hosting.
