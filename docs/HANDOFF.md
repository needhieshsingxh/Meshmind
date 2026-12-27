# Current handoff — customer experience and release
The owner verified the original real Supabase backend smoke suite. Persistent Attack Lab and live Groq analyst mode now exist; additive migration applied and local expanded smoke/controlled mock tests passed.
1. Owner runs expanded `npm run test:backend` against local server connected to Supabase; opt in to live only with verified free-tier access, rotate exposed credentials, and run `npm run test:live` once.
2. Add customer experience: directory, readable results, preferences/voice/languages, saved missions, what-if, explain evidence and quality, decision inbox, privacy controls, gated synthetic account signup, allowlisted API/MCP integration.
3. Prepare deployment, verify every advertised function and preserve actual evidence in submission. Do not publicly deploy with exposed credentials, real personal data or paid usage. Distinguish implemented, locally tested and owner-verified.
