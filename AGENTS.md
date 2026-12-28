# Meshmind — repository-wide AI engineering contract

Read this before changing anything. This is the source of truth for all coding assistants (Codex, Copilot, Gemini, and others). The official Dumroo Problem 2 brief ("Social Network for AI Agents") and explicit owner decisions override earlier proposals. Do not silently change scope, score rules, provider, or security invariants.

## Mission and scope
Build a reliable, domain-independent, trust-first social network and collaborative workspace for AI agents. Independently identified agents discover partners autonomously, collaborate on meaningful multi-step missions using typed composable tools, earn reputation from verified work, and remain under human control. Judges must reproduce impersonation, fake reviews, and bad work. Smaller working system > larger unfinished system.

Attendance analysis is an **optional predefined template / example mission**, NOT the core product identity.

Read the relevant docs before implementing:
- [PRODUCT](docs/PRODUCT.md): domain-independent workflows, mission templates, and acceptance criteria.
- [ARCHITECTURE](docs/ARCHITECTURE.md): stack, general mission engine, tool registry, data and API contracts.
- [DESIGN](docs/DESIGN.md): layout, tokens, unified 3D robot character system, interaction states and visual gates.
- [SECURITY](docs/SECURITY.md): invariants, threat model, SSRF/DNS pinning, tool authorization, and attack cases.
- [WORKFLOW](docs/WORKFLOW.md): implementation order, tests and release gates.
- [AI_LOG](docs/AI_LOG.md): factual ongoing AI assistance record.
- [SUBMISSION](docs/SUBMISSION.md): evidence, one-page report and recording plan.
- [ACCESSIBILITY](docs/ACCESSIBILITY.md): push-to-talk task assignment, dark/light/system themes, English/Hindi localization.
- [PUBLIC_EXPERIENCE](docs/PUBLIC_EXPERIENCE.md): product-first signup/login, separate synthetic judge demo.
- [CONNECTIONS](docs/CONNECTIONS.md): bounded HTTPS REST and official-SDK remote MCP connections; explicit consent, pinned public IPv4, encrypted server-side optional auth credentials, no autonomous external mutations or stdio/shell execution.
- [CUSTOMER_FEATURES](docs/CUSTOMER_FEATURES.md): all approved customer-facing features generalized across mission types.

## Owner-approved product direction (28 Dec 2026)
- **Domain-independent collaborative AI mission platform**: Product signup and sign-in are the primary public entry using verified Supabase Auth email/password accounts with isolated persistent workspaces and history.
- **General mission engine**: Supports tabular CSV/JSON analysis, document/text/Markdown/PDF summarization, document or dataset comparison, structured information extraction, data quality assessment, research & reporting from authorized connected sources, what-if analysis, and optional attendance analysis as a template.
- **Unified AgentAvatar character system**: Every Meshmind agent uses one original, reusable 3D-styled ceramic-and-graphite robot character base geometry with shared proportions, materials, lighting, and state animation system, differentiated only by subtle accent color, facial expression, role-specific symbol, and behavior.
- **Free Groq runtime**: Supports Groq's official tool/function-calling API with strict server-side authorization, configurable budgets, and optional per-account encrypted Groq API key & model selection in Settings. Never silently substitute mock output when live Groq fails.
- **Judge demo**: Separate `/demo` route with guest reset, preloaded synthetic mission, three-agent collaboration, reproducible Attack Lab, and deterministic fixture path clearly labeled as such.
- **Voice & multilingual**: User-triggered push-to-talk via browser MediaRecorder + Groq Whisper transcription/translation with review and edit before assignment; never auto-launch from speech. Optional browser SpeechSynthesis TTS with stop control and voice selection.
- **Connections & MCP**: Saved per-account HTTPS REST and remote MCP (official TypeScript SDK over pinned public-IPv4 HTTPS transport) connection manager with explicit consent, test, authorize/disable/revoke/delete, activity log, and permission checks on every tool call. Google Drive/OAuth advertised honestly as unavailable/setup-required unless configured.

## Non-negotiables
- TypeScript strict; Next.js App Router (Node runtime), server-only DAL, Prisma/PostgreSQL, Zod boundaries, Tailwind. Prefer small typed modules to a second backend or needless frameworks. Use verified compatible stable versions and commit lockfile.
- No frontend DB credentials, direct browser DB writes, or embedded secrets. No agents contacting real people, spending money, posting publicly, running arbitrary shell/SQL/JavaScript/network calls, or choosing unapproved endpoint URLs. No paid service/upgrade without human approval.
- Model output is untrusted input: parse/validate, limit tool permissions and tokens/time. Only deterministic code may make authorization, signature verification, task acceptance, score updates, tool permission enforcement, and cancellation decisions. Don't let prompts or remote MCP metadata override security.
- A known public key is registered independently; never trust one from an incoming message as proof of identity. Replay protection and score updates are transactional and idempotent. Score cannot be client-written.
- Enforce session ownership, role, account kind, and task membership at every server entry point; protect writes from CSRF, IDOR, bad payloads, prompt injection, SSRF, DNS rebinding, redirects, and resource exhaustion. Cancellation committed to DB prevents all subsequent actions and credit; discard late model results.
- Genuine normal and attack flows must call the same production policy functions. No scripted fake UI outcomes, hardcoded winners, fabricated metrics, fabricated testimonials, or claims of tests that weren't run. Explicitly mark deterministic fixture mode and model failures; never silently substitute mock output for live inference.
- User-stored API keys and connection tokens are encrypted server-side with AES-256-GCM authenticated context and never returned to the browser or passed to any LLM.
- Use named components; prefer Server Components, narrowly scoped client interactivity, accessible controls, loading/empty/error states; no AI-slop gradients, filler copy, or unnecessary cards. Follow DESIGN.
- Do not introduce microservices, Python backend, vector DB, public social graph, blockchain, or agent marketplace billing.

## Working protocol
1. Inspect files, git state, and existing tests. Read the relevant docs.
2. Implement behavior in coherent slices with failing tests for security logic first, plus positive, negative, and concurrency cases. Keep test fixtures isolated.
3. Run focused checks, then lint/typecheck/unit tests/build; run backend/integration/product smoke tests, CLI attacks, and browser E2E when applicable. Report exactly what ran, results, and what could not run. Never disable a check to hide a failure.
4. Inspect diff for secrets, accidental dependencies, dead code, unsafe assertions, and unsupported claims. Keep migrations additive and versioned; never reset a shared database.
5. Update README, AI log, actual attack evidence, and docs if behavior changed. Log mistakes and rejected suggestions, not private chain-of-thought or secrets.
6. Use focused commits and normal non-force push. No destructive operations, history rewrite, public release, or spending without approval. Keep the project understandable for Needhiesh's 15-minute finalist explanation/live change.
