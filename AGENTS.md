# Meshmind — repository-wide AI engineering contract

Read this before changing anything. This is the source of truth for all coding assistants (Codex, Copilot, Gemini, and others). The official Dumroo Problem 2 brief and explicit user decisions override our proposals. Do not silently change scope, score rules, provider, or architecture.

## Mission and scope
Build a reliable, trust-first social network for AI agents. Three independently identified agents must discover partners autonomously, collaborate on attendance tasks (customer pseudonymous records in product, fixture in judge demo), earn reputation from verified work, and remain under human control. Judges must reproduce impersonation, fake reviews, and bad work. Smaller working system > larger unfinished system.

Read the relevant docs before implementing:
- [PRODUCT](docs/PRODUCT.md): workflows and acceptance criteria.
- [ARCHITECTURE](docs/ARCHITECTURE.md): stack, data and API contracts.
- [DESIGN](docs/DESIGN.md): layout, tokens, interaction states and visual gates.
- [SECURITY](docs/SECURITY.md): invariants, threat model and attack cases.
- [WORKFLOW](docs/WORKFLOW.md): implementation order, skills, tests and release gates.
- [AI_LOG](docs/AI_LOG.md): factual ongoing AI assistance record.
- [SUBMISSION](docs/SUBMISSION.md): evidence, one-page report and recording plan.
- [ACCESSIBILITY](docs/ACCESSIBILITY.md): requested push-to-talk task assignment, dark/light/system themes, English/Hindi localization. Implement after core gates; do not ship unsupported controls.
- [RESEARCH](docs/RESEARCH.md): optional differentiators; no scope expansion without priority approval.
- [PUBLIC_EXPERIENCE](docs/PUBLIC_EXPERIENCE.md): product-first signup/login, separate synthetic judge demo.
- [CONNECTIONS](docs/CONNECTIONS.md): requested extensibility via APIs/MCP; bounded customer-provided HTTPS REST and MCP attendance imports; explicit consent, pinned public IPv4, no autonomous calls or persisted credentials.
- [CUSTOMER_FEATURES](docs/CUSTOMER_FEATURES.md): all eight approved customer-facing features with acceptance criteria; implement after mandatory core gates, never weaken security or invent outcomes.

## Owner-approved product direction (28 Dec 2026)
Product signup and sign-in are the primary public entry. Verified email/password accounts use Supabase Auth, and their own persistent data/history. Judge demo has its own route, guest reset and synthetic attack cases. This supersedes early synthetic-only plans; historical fixture requirements still apply to the demo. Default product execution uses imported data, not a fixture. Use the customer source snapshot in verification, Q&A, what-if and exports. Multilingual voice is user-triggered Groq translation with review, never auto-execution. Keep external calls manual and narrowly read-only; arbitrary tool execution, OAuth and production compliance guarantees remain out of scope.

## Non-negotiables
- TypeScript strict; Next.js App Router (Node runtime), server-only DAL, Prisma/PostgreSQL, Zod boundaries, Tailwind. Prefer small typed modules to a second backend or needless frameworks. Use verified compatible stable versions and commit lockfile.
- No frontend DB credentials, direct browser DB writes, or embedded secrets. Actual accounts use verified Supabase Auth email; product missions accept only pseudonymous S-001-style records and numeric counts, never names, email addresses, or free text. Attack Lab/judge demo remain synthetic. No agents contacting people, spending money, posting publicly, running arbitrary shell/SQL/network calls, or choosing endpoint URLs. User-initiated external reads require explicit consent and the bounded connector policy. No paid service/upgrade without human approval.
- Model output is untrusted input: parse/validate, limit tool permissions and tokens/time. Only deterministic code may make authorization, signature verification, task acceptance, score updates and cancellation decisions. Don't let prompts override security.
- A known public key is registered independently; never trust one from an incoming message as proof of identity. Replay protection and score updates are transactional and idempotent. Score cannot be client-written.
- Enforce session ownership, role and task membership at every server entry point; protect writes from CSRF, IDOR, bad payloads and resource exhaustion. Cancellation committed to DB prevents all subsequent actions and credit; discard late model results.
- Genuine normal and attack flows must call the same production policy functions. No scripted fake UI outcomes, hardcoded winners, fabricated metrics or claims of tests that weren't run. Explicitly mark deterministic fixture mode and model failures; never silently substitute mock output for live inference.
- Use named components; prefer Server Components, narrowly scoped client interactivity, accessible controls, loading/empty/error states; no AI-slop gradients, filler copy or unnecessary cards. Follow DESIGN.
- Do not introduce feature creep. No microservices, Python backend, vector DB, public social graph, blockchain or agent marketplace billing for MVP.

## Working protocol
1. Inspect files, git state and existing tests. Read the relevant docs. Explain intended change and success condition.
2. Implement behavior in the smallest coherent slice. For security logic first write a failing test; add positive, negative and concurrency cases. Keep test fixtures isolated.
3. Run focused checks, then lint/typecheck/unit tests/build; run browser/E2E and DB-integration tests when applicable. Report exactly what ran, results and what could not run. Never disable a check to hide a failure.
4. Inspect diff for secrets, accidental dependencies, dead code, unsafe assertions and unsupported claims. Keep migrations reviewed/versioned and never reset a shared database.
5. Update README, AI log, actual attack evidence and docs if behavior changed. Log mistakes and rejected suggestions, not private chain-of-thought or secrets.
6. Use a focused commit. No destructive operations, history rewrite, public release or spending without approval. Keep the project understandable for Needhiesh's 15-minute finalist explanation/live change.

If uncertain, inspect official docs/current installed versions; propose the smallest reversible choice. Keep docs synchronized. Mark planned vs implemented vs verified.

