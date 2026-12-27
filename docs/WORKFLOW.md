# Agent-assisted engineering workflow

## Sequence (stop adding features before freeze)
1. Scaffold Next.js/TS, strict lint/typecheck, pin versions, CI commands, secure env validation. Build a simple app shell.
2. Pure domain schemas and deterministic fixture first; write positive/negative tests. Agent registry, discovery, signature/replay, verifier, reputation idempotency.
3. Prisma schema/migrations and secure session-scoped DAL, transaction/concurrency tests. Wire workflow engine/step lease, cancel, audit and review policy.
4. Groq adapter; model validation, limited tools, quota, real live smoke test, labeled fixture mode. Verify runtime DB connection and hosted limits.
5. Product UI as vertical slices (mission -> result -> attacks -> evidence), responsive accessibility and state checks. Never build UI on fake metrics.
6. Reproduce 3 attacks with isolated fixture via CLI and browser. Run security review and clean setup, build, Vercel deploy, judge access. Record early demo, finish one-page report from results.
7. Freeze code at event 20h checkpoint (28 Dec 3 PM IST per event timeline), preserve final commit, submit before event ends (7 PM IST) or earlier organizer portal deadline. No overnight-only dependencies.

## Skills/tools to use at the relevant stage
- Vercel React Best Practices skill: React code review, avoid request waterfalls, minimize client components/bundle and serializable data, accessible behavior.
- Supabase skill + Supabase Postgres Best Practices skill: check current docs/changelog before integration; schema, indexes, pooler, RLS/grants, SQL and security advisor. Use connected project read-only inspection until reviewed migrations; don't mutate other projects.
- Vercel deployment/env/verification skills when deploying: use Hobby; do not incur charges, keep secrets server-side, inspect build logs, smoke test.
- Browser control for actual interaction/visual inspection; Playwright for reproducible E2E once installed. Browser tools do not substitute for asserts.
- Security workflow: use OWASP-inspired threat checklist in SECURITY, tests for trust boundaries, dependency audit and review. No claiming an installed security plugin if unavailable.
- External skills previously shortlisted (Impeccable, Superpowers, Context7) are optional after verifying authentic source, installation, safety, license and tool compatibility; don't install random scripts/skills at deadline. Keep core workflow executable without them. No personal skill installed by this plan.

## Review playbooks (read when relevant)
- Design review: load DESIGN, compare screenshots at all targets, walk every button via keyboard and pointer; no filler or unsupported metric.
- TDD/security review: load SECURITY; for new policy define positive + negative + replay/concurrency assertions first; then minimal implementation and run suites.
- Release review: load SUBMISSION; clean checkout build and actual attack run; compare evidence and video to final commit.
- Model handoff: AI coding assistant writes scope, changed files, checks run and unresolved items. Separate reviewer evaluates diff against docs and real test output; do not request whole-code rewrite.

## Coding assistants
Codex/ChatGPT: main implementation and integration; GitHub Copilot: focused editor fixes/tests, use repo custom instructions; Gemini: independent critique of diff and architecture, use GEMINI.md in CLI or provide repo docs manually in chat. Never supply secrets. Assign disjoint files to parallel contributors if user explicitly requests; integrate with shared contracts, avoid overlapping writes. No claims about model quotas, actual usage or independent review without proof.

## Gate commands (names planned, implement before claiming)
npm ci; npm run lint; npm run typecheck; npm run test; npm run test:integration; npm run build; npm run test:e2e; npm run attack:impersonation; npm run attack:fake-reviews; npm run attack:bad-work.
Record exact command, commit, fixture and output. If tool inaccessible, explain what was not tested. No paid services, silent mock fallback, fake logs, fabricated reviews or score claims. Update README and AI_LOG/attack evidence after every meaningful milestone.

## Sources for AI instructions
- https://docs.github.com/en/copilot/customizing-copilot/adding-custom-instructions-for-github-copilot
- https://geminicli.com/docs/cli/gemini-md/
