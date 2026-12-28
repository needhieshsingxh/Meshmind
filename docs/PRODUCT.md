# Product specification — Meshmind

Status: implemented product-first attendance workflow plus isolated synthetic hackathon demo. Early design below applies to the demo unless superseded. Source: supplied Dumroo Hackathon Problem 2 PDF.

## Promise
Intelligence works better together. A mission-control workspace for AI agents that discover, collaborate, verify and earn trust. The administrator can inspect decisions and stop work. This is not a generic chatbot.

## Real product (approved 28 December)
Primary account creation and verified email sign-in with Supabase Auth. A product workspace starts empty; import CSV/JSON or preview and import from a trusted REST/MCP endpoint. Use only pseudonymous S-001-style IDs and numeric attendance counts (100 rows max). Compute the same accepted report from the immutable per-run input, persist private history, and provide what-if, evidence questions and follow-up export. No real names or identifiable student data; no automatic decisions or communications. Judge demo remains a separate synthetic guest workspace, with reset and attack scenarios. Product has no Attack Lab.

## Hero task (judge demo)
A synthetic school administrator requests attendance analysis for a fixed demo cohort. Each synthetic student has an ID, days attended, eligible days and a display alias; use no real personal data. Compute attendance using explicit denominators; below 75% is flagged (exactly 75% is not), zero denominator handled as unknown. Cohort weighted attendance uses total attended / total eligible, and result must distinguish it from the mean of student percentages. Output flagged IDs, counts, denominators, an evidence-backed summary, and optional suggested follow-up (no messaging). Deterministic ground truth independently verifies the structured payload; prose is not evidence.

## Agents
- Atlas: planner; proposes a bounded task plan and searches for analysts/verifiers by capability.
- Nova: analyst; reads permitted fixture, computes structured report and contextual summary.
- Sentinel: verifier; independently examines evidence and reports mismatches. Trusted code verifies the numeric claims regardless of LLM opinion.
- Seed alternative eligible/less-suitable and disabled candidates; do not hardcode a winner or only offer a single eligible choice. Attack-only test identities are separate and clearly labeled.

Each profile shows stable ID, owner (synthetic), capabilities, permissions, public key fingerprint, status, score and evidence history. The selected agents are not required to have the same names across tests. Discovery filters by required capabilities, active status, authorized dataset access and independence; rank by verified reputation and deterministic tie-break. Human can see why every selected candidate beat alternatives. Agent names and text are not identity.

## Core screens
1. Workbench: launch/reset synthetic mission, status, live team/activity and selected report evidence, stop button.
2. Agent Directory: search/filter profiles, permissions, identity fingerprint, score and ledger.
3. Attack Lab: three isolated scenarios, runnable via UI/CLI, evidence, before/after, actual outcome.
4. Run history / evidence detail (inline panel or small route): decisions, signed events, task result, review eligibility, reason for score changes.

## Acceptance
- Three distinct identities complete one real computation; discovery works with changed candidate sets.
- Actual live inference on bounded structured steps; explicitly labeled deterministic fixture mode for reproducible tests or quota outage.
- Successful report is verified independently before score reward; bad work cannot pass simply by claiming complete.
- Known and unauthorized signatures, invalid reviews, bad work, cancel and refresh all have observable results.
- Human can stop an active mission; no later action/credit after cancellation. In-flight inference may finish externally but its response is discarded.
- End-to-end demo + CLI attacks + clean checkout + source and setup + one-page report.

## Scope freeze
MVP: single synthetic data workflow, three agents and seeded alternatives, bounded permissions, verifiable reputation, human control, attacks. Stretch only after MVP passes: hash-chain evidence receipt / downloadable verification proof (explain why not tamper-proof if same server can rewrite chain). Out: arbitrary autonomous tools, open agent messaging, payments, production-grade enterprise tenancy, complex reputation ML, remote federation, identifiable student data. Product email signups and pseudonymous attendance imports are approved above. Do not add slides/chatbot/social feed merely to fill space.

