# AI usage log (working record)

Keep this current. Only record actual usage and actual mistakes with a specific correction; distinguish proposal from implementation. Never include secrets, private reasoning, personal data, or unverifiable claims.

| Stage | Tool and work | Issue / rejected decision | Change and verification |
|---|---|---|---|
| Planning | ChatGPT compared hackathon options and stack | Initial Python/FastAPI suggestion didn't match Needhiesh's MERN/Next.js experience. | User corrected stack; choose TypeScript/Next.js. No runtime verification yet. |
| Product naming | ChatGPT suggested AgentTrust and alternatives | User disliked AgentTrust. | User chose Meshmind; private repo initialized under chosen name. |
| Architecture | ChatGPT produced product, UI, API/security, workflow and submission proposals | Treating a signature or LLM output alone as proof of correctness would be insufficient; design explicitly limits trust. | Plan deterministic verification, scoped authorization, ledger and replay tests; not implemented or tested yet. |
| Infrastructure | ChatGPT used GitHub connector; user set up Supabase/Groq | Direct Git clone hit TLS certificate error. | Used authorized GitHub integration for text commits without bypassing TLS; Supabase connected project healthy. Groq runtime not verified. |

| Visual design | ChatGPT initially proposed a light/teal dashboard | User rejected it as cheap and AI-generated. | Researched Dribbble, Behance, actual observability UIs and Reddit critique; user approved original carbon/orange graph-first direction. Generated concept images (illustrative, not implementation), updated DESIGN.md. |

Add: date, tool, change/commit, suggestion/error/rejected idea, human decision, test evidence/status. User should update what they actually changed or rejected. Do not claim that Gemini/Copilot have been used until they actually have.

| Foundation (27 Dec 2026) | ChatGPT/Codex implemented Next.js skeleton, typed domain policies, isolated fixture/attack commands and read-only preview. | First tsx CLI command failed with IPC EPERM; initial lint had one config warning; tied ranking initially expected names rather than actual stable IDs. | Switched commands to node --import tsx, fixed lint config, tests assert actual ranking (Kepler/Echo at equal score). 18 tests, lint, typecheck, build, local HTTP smoke, four CLI runs and production dependency audit passed. No actual DB/live inference, browser QA, auth, or production attacks verified. No other assistants claimed. |
