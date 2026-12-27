# Current handoff — final owner verification
Core and customer features, synthetic account access and bounded connectors have been implemented and tested against a disposable local database. Four additive Supabase migrations are applied and checked. The owner previously passed the real normal mission smoke; expanded attack/connector tests and actual external providers still require owner-side configuration.
1. Follow MORNING_CHECKLIST.md. Rotate exposed credentials before release. Confirm the actual current schema, run both backend smoke commands, test browser features.
2. Test opt-in Groq, synthetic accounts and any owner-configured trusted endpoint only if free and authorized; retain guest/fixture fallback as clearly labeled independent mode. No arbitrary remote tool calls or real Google Drive.
3. Deploy after reviewing the cost/access constraints. Use DEMO_SCRIPT.md and SUBMISSION_REPORT.md, update pending evidence, record in the user's own voice, and freeze a tested commit.
