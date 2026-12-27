# Next coding milestone — real model and persistent attacks

Read AGENTS.md, ARCHITECTURE.md, SECURITY.md, PRODUCT.md, WORKFLOW.md, PUBLIC_EXPERIENCE.md, IMPLEMENTATION_STATUS.md. Preserve the working persistent fixture flow, schema/migration history, and cinematic entry.

## Gates first
1. Owner sets private env locally, runs `npm run config:check -- --connect`, `npm run dev` and `npm run test:backend` against the actual Supabase project. Do not ask for secrets in chat. Fix any connection/transaction issue without disabling TLS. The existing schema has already been migrated; do not replay migration or reset.
2. Add the three **persistent** isolated attack scenarios using same signed authorization/review/verification/ledger path; evidence before/after; only synthetic data. Maintain valid review and nonces with database uniqueness. Impersonation and fake reviews do not credit or punish unverifiable identities. Signed bad work incurs attributable -15.
3. Add bounded actual Groq inference: verify currently available model, strict schemas, limit timeout/retry/token budget, no arbitrary tools. Fixture stays explicit. Add persisted lease/version recheck for inference outside transaction; cancellation increments version and discards late output. Distinguish provider failure from bad work. No automatic paid calls.
4. Build attack lab and refine mission UI; early deploy after real integration/attack gates. Then approved customer enhancements, managed gated synthetic signup, API/MCP sandbox, themes/voice/languages.

## Acceptance
- All existing 27 tests, backend smoke, CLI attacks, lint/typecheck/build still pass.
- Actual Supabase runtime checked (not just local PGlite), real live model smoke separately from fixture.
- Reproduce persistent attacks with expected/observed evidence and honest limitations. No fake states or concealed failures.
- Update README, AI_LOG, IMPLEMENTATION_STATUS and submission evidence. Commit narrowly, keep secrets out of logs and Git.
- Preserve the unified interactive mission graph; do not introduce generic dashboard widgets. One AI editor per file scope; review diffs independently.
