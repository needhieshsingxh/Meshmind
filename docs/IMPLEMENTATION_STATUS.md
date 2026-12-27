# Implementation status — milestone 1

Date: 27 December 2026. Scope: foundation and isolated, executable domain policy harness, not a finished hackathon submission.

## Implemented
- Next.js App Router / strict TypeScript / Tailwind CSS, pinned npm manifest and lockfile, local lint/typecheck/test/build and four fixture CLI commands.
- Original carbon/orange homepage and read-only fixture preview; computed discovery rankings, input rows, independent verification and weighted attendance. The homepage is a basic foundation, not the approved cinematic 3D final design.
- Attendance boundaries and independent verification, stable candidate ranking and rejection rationale, Ed25519 signed canonical JSON payload digests and scope/expiry checks, pure score and review policy.
- Isolated fixture runs use fresh signing keys, in-memory nonce replay tracking, and the same domain functions. Normal run yields a verified report and rewards three agents. No database concurrency or authentication claims.

Tie-break is ascending stable internal ID, not the display name: all fresh fixture profiles start at 50, so Kepler and Echo win ties alongside Atlas; alternate registries change winners. This is purposeful and not a hardcoded winner.

## Observed checks
- `npm run test`: 18/18 passing, 5 files.
- `npm run lint`: passed without warnings after config fix.
- `npm run typecheck`: passed.
- `npm run build`: production build passed; routes / and /preview statically rendered.
- Local production server HTTP smoke: both routes returned expected content; configured response headers present. Full browser/mobile interaction/visual QA not run.
- `npm audit --omit=dev`: zero reported vulnerabilities at check time; this is not a security certification.
- Initial direct tsx CLI use failed on IPC in execution environment; corrected to node --import tsx, all four commands ran successfully.

## Actual isolated fixture outcomes
| Command | Observed result | Score changes |
|---|---|---|
| npm run demo:fixture | verified | Atlas, Kepler, Echo each 50 → 55 |
| npm run attack:impersonation | impersonation_and_replay_rejected | claimed victim and fixture attacker 50 → 50 |
| npm run attack:fake-reviews | unearned_reviews_rejected | beneficiary and both Sybil fixture identities 50 → 50 |
| npm run attack:bad-work | bad_work_rejected | Kepler 50 → 35; Atlas and Echo remain 50 |

Repeat these commands after next milestone changes. Actual persisted and live inference attacks still need implementation and evidence. The isolated harness uses ephemeral keys, in-memory replay set and score array; those are NOT a substitute for transaction-enforced runtime security. The fixture signature event is cryptographic acceptance only, not final authorization.

## Not implemented
Postgres schema/runtime, signup/guest session, authenticated ownership, transactional nonce/score and review writes, run orchestration/cancellation, live Groq, browser workspace and attack lab, customer features, voice, multilingual, theme switch, real MCP/custom API connections, final 3D homepage, deployment and final submission. No claims of completed security attacks in a deployed product. No database changes, credentials or paid services used in this milestone.
