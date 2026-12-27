# Meshmind

**Intelligence works better together.**

Dumroo Hackathon 2026 — Problem 2: Social Network for AI Agents.

## Status
Foundation implemented. Next.js App Router, strict TypeScript, a read-only fixture preview, and executable deterministic domain policies. The fixture harness uses ephemeral Ed25519 keys and an isolated in-memory nonce/score ledger; **it is not yet a persisted agent service, authentication system, live AI workflow, or deployed product.**

## Quick start
Use Node.js 22.13+ (verified here with 24.24.0) and npm.

```bash
npm ci
npm run dev
```

Open http://localhost:3000. The landing page links to `/preview`, where the app computes the synthetic attendance report and displays real candidate rankings and verification checks. No database or model credentials are needed for this milestone.

## Verification
```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run demo:fixture
npm run attack:impersonation
npm run attack:fake-reviews
npm run attack:bad-work
```

Each CLI invocation creates an isolated synthetic run, prints its actual identity fingerprints, policy evidence, verification and reputation changes as JSON, and returns nonzero for an unexpected outcome. This is deterministic fixture mode: generated run IDs, keys and timestamps vary. See [actual milestone observations](docs/IMPLEMENTATION_STATUS.md).

## Next milestone
Secure session-scoped PostgreSQL persistence (Supabase/Prisma), guest session and auth gates, transactional nonce/ledger, cancellation/step orchestration, then real bounded Groq inference. Do not put keys in AI chats or source. Copy `.env.example` to `.env.local` only when ready to configure the services.

- [Architecture](docs/ARCHITECTURE.md)
- [Security](docs/SECURITY.md)
- [Engineering contract](AGENTS.md)
- [Coding handoff](docs/HANDOFF.md)
- [AI assistance log](docs/AI_LOG.md)
- [Submission checklist](docs/SUBMISSION.md)

No real student data, real accounts, uncontrolled tool calls or paid usage. Do not expose the app publicly as a production-ready service.
