# Next coding milestone — persistence, session and orchestration

Read AGENTS.md, ARCHITECTURE.md, SECURITY.md, PRODUCT.md, WORKFLOW.md, PUBLIC_EXPERIENCE.md and IMPLEMENTATION_STATUS.md. Keep the verified fixture tests running; do not rewrite the working domain policy functions.

## Target
Implement the next coherent backend slice. Set up pinned Prisma/PostgreSQL dependencies and schema/migrations; secure opaque guest demo session using server-side hashed tokens, expiry, origin and quota boundaries; scope every record to session; add atomic nonce consumption and credit ledger; wire bounded step/cancel operations with optimistic version checks. Use synthetic fixture first. Test ownership, replay, duplicate credit, cancellation and late response. No fake auth, no unbounded session creation, no arbitrary external requests.

Add a separate, clearly labeled live Groq adapter only after these guarantees pass. Supabase credentials are entered by the owner locally; never ask them to paste private keys or passwords in chat. Review migrations before applying; avoid destructive operations. No paid service.

## Acceptance
- Clean clone + npm ci and existing 18 tests continue passing.
- Reviewed migration(s), actual local/database integration test if credentials available, no secrets in commit.
- Authenticated API routes check session ownership, permission and validated payload per entry point.
- Idempotent, atomic nonce and reputation persistence; cancelled/terminal runs cannot commit late work.
- Clearly labeled fixture vs live mode and truthful error handling.
- Update README, AI_LOG, IMPLEMENTATION_STATUS; report commands run and anything unverified.

## Coordination
Use one AI editor per branch/file scope. Copilot implements routine pieces under these docs; ChatGPT/Codex should review or implement policy-sensitive transactions and cancellation. Gemini reviews actual diff and negative tests rather than replacing working source. Do not merge overlapping unreviewed changes.
