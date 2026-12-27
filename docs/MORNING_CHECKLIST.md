# Morning checklist — Meshmind
Run in order. Do not share secrets in screenshots, chat, terminal logs, GitHub, or the recording.

## 1. Update and validate locally
Stop the currently running Next server first (Ctrl+C). From the existing repo:
```bash
git pull --ff-only
npm ci
npm run config:check -- --connect
npm run lint
npm run typecheck
npm test
npm run build
npm run dev
```
If npm encounters ENOTEMPTY again, stop all Next/npm processes using the checkout, remove only node_modules from this local repo and rerun npm ci. Preserve package-lock.json. ESLint 10 is intentional; compatibility metadata warnings from upstream plugins are known, but the actual lint checks pass. Do not use --force, --legacy-peer-deps or disable certificate checking.

The existing Meshmind database already has all four migrations applied; do not reset it or run db push. The config checker confirms the new tables/columns. The original real Supabase backend test passed previously; this new expanded test must be rerun.

In a second terminal (with server running):
```bash
npm run test:backend
npm run test:integrations
```
Both create isolated synthetic sessions; both log out afterwards. All three attack defenses should pass, with only bad work penalized. Check normal and thorough report, stop, history, permissions, inbox, theme, Hindi and mobile. Test microphone only if comfortable with browser speech-provider processing; no sensitive information.

## 2. Rotate previously shared secrets before release
Replace the previously exposed database password, Groq key and demo access code privately. The agent encryption secret is also sensitive: rotating it breaks old sessions' encrypted fixture keys. Retire/expire existing sessions or implement an explicit key migration before replacing it. Use a new random secret for fresh sessions; do not promise old encrypted data can be recovered. Avoid real personal data and real passwords. No passwords/keys in video, repository, env examples or public links. Keep the repo private until judge sharing has been decided.

## 3. Optional real provider verification
- Groq: verify account/free-tier model availability in its dashboard, use a new key, set GROQ_LIVE_ENABLED=true and supported GROQ_MODEL, restart. Run npm run test:live once; note actual result or failure. Live requests are only the analyst, not planner/verifier, and no fake fixture fallback.
- Supabase Auth: only if wanted. Dashboard API Keys: modern publishable and secret keys, Project URL. Set the four new account env variables as README describes; keep secret server-only. Disable public signup. Try a new made-up handle with demo-only password; create, finish a run, log out, sign in, check history. If reserved example.invalid alias fails real provider validation, leave guest mode available and investigate; do not substitute real email. Account deletion/recovery is not implemented.
- Custom REST/MCP: optional trusted synthetic endpoint only. Built-in API/MCP already work without extra keys. To connect remotely, set allowlisted exact URL + host and endpoint-specific token. Remote discovery is limited and does not grant agent tool execution. No Google Drive or real OAuth in the current demo.

## 4. Free deployment (after review)
Vercel Hobby for this personal non-commercial hackathon demo (check current eligibility), existing Supabase Free, Groq free-tier only if verified. Do not add payment/upgrade; if a plan or account requires billing, stop. Official docs: https://vercel.com/docs/plans/hobby , https://supabase.com/kb/faqs/platform/free-postgres-for-side-projects , https://console.groq.com/docs/rate-limits .
1. Import the private personal GitHub repo in Vercel. Next.js framework, project root, Node 22+ and default npm scripts.
2. Add server-only DATABASE_URL (transaction pooler), DEMO_ACCESS_CODE, AGENT_KEY_SECRET and optional provider variables. DIRECT_URL is CLI-only; it is not required for deployment. Do not use NEXT_PUBLIC_ prefixes for any secrets. Keep live/accounts/remotes false initially. Set APP_ORIGIN to the exact final HTTPS URL with no trailing slash. A preview with a different origin cannot mutate data.
3. Deploy and check logs; redeploy after changing production environment variables. Verify / and /preview, then gated /workspace in a fresh browser. Check real deployed read/write and 3 defense outcomes with synthetic data. Do not run an automated test against production until you have set the intended APP_ORIGIN and consented to creating isolated demo records. No real data.
4. Share demo access code separately with judges only, not on the public homepage. If Vercel protection or private GitHub blocks judge access, adjust permissions intentionally. Verify video and deployment links in a signed-out window.
5. Free projects can pause/limit usage; check access immediately before judging. Keep a local recording and reproducible instructions.

## 5. Submission
See DEMO_SCRIPT.md and SUBMISSION_REPORT.md. Verify portal video duration, exact submission fields, code freeze, and file format. Record actual application behavior after owner-side checks. Replace the pending evidence/link placeholders; do not claim Groq, managed auth or remote integrations have run against real services until verified. Export the report as a single page and inspect readability. Freeze a tested commit; reserve a backup copy locally.
