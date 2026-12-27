# Current handoff — accounts, integrations and release
The owner verified the original real Supabase backend smoke suite. Persistent Attack Lab, bounded Groq analyst mode and the customer workspace now pass expanded local HTTP and browser tests. Both additive DB migrations applied and constraints verified.
1. Owner runs expanded `npm run test:backend` against local server connected to Supabase; opt in to live only with verified free-tier access, rotate exposed credentials, and run `npm run test:live` once.
2. Implement gated synthetic accounts and bounded allowlisted integration discovery; do not accept real student data or arbitrary URLs.
3. Prepare deployment and final demonstration; verify every advertised function. Public release only after credential and provider configuration checks. Distinguish implemented, locally tested and owner-verified.
