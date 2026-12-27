# Submission pack (working)

Official deliverables: working code with setup/attack instructions; short demo showing collaboration and all 3 attacks; ONE PAGE design, attack outcomes, omitted scope and rationale, AI log. Top-10 finalist explanation and small live change (15 min). Verify portal specifics. No secrets, real people/data/spending/posts.

## Attack evidence tracker — NOT RUN
| Scenario | Command (planned) | Attacker/target + score before/after | Actual result | Evidence |
|---|---|---|---|---|
| Impersonation | npm run attack:impersonation | Pending | Not run | Pending |
| Fake reviews | npm run attack:fake-reviews | Pending | Not run | Pending |
| Bad work | npm run attack:bad-work | Pending | Not run | Pending |
For each: fixture/reset, commit, exact command; actual exploit attempted, policy response, assertion (blocked/partial/succeeded), score outcome, screenshot/log path, residual risk. All attacks must be runnable by judges from clean setup. Preserve any honest failure.

## One-page report outline
- Problem + design (agents, discovery, identity, reputation, control).
- 3-attack actual outcome table with before/after, repro link and limitation.
- Original thinking (only implemented bonus, explain inspiration).
- What we omitted and why (not hidden mandatory features).
- AI log (actual use, actual mistake, human correction and evidence).
- Repo/demo/live link if applicable. Keep ~350–450 words, export PDF and inspect one page.

## Demo storyboard (target 2:45; confirm portal limit)
0:00–0:12: product first. "How do we know an AI agent is who it claims to be, and can actually do its work?"
0:12–0:28: synthetic school task, actual problem and candidate registry.
0:28–0:55: agent autonomously discovers team, real collaboration, independent verification and report.
0:55–1:12: impersonation—attempt, actual decision and scores.
1:12–1:35: fake reviews—show extra accounts, eligibility and actual score.
1:35–1:58: bad work—compare expected/actual output, score change.
1:58–2:20: evidence inspector + stop an active mission, show what cancellation means.
2:20–2:45: impact, honest limitation, repo and reproducibility.
Use Needhiesh's own voice; 1080p readable screen, hide keys/notifications; no false claims or misleading cuts; verify link anonymously. Record after actual tests; no fabricated screenshots.

## Release checklist
- [ ] Teamwork/discovery (25), trust & safety (25), code quality (20), original thinking (15), demo & AI log (15).
- [ ] Clean checkout, reproducible commands, seed and setup; all 3 attack evidence rows complete.
- [ ] Free deployment tested, public/authorized judge access checked; no uncontrolled API quota abuse.
- [ ] Final video, one-page report PDF, README and submission links verified.
- [ ] Freeze final tested commit; no secrets or personal data. Verify how to share private repo or make it public **only when user authorizes**.
- [ ] Practice 15-minute explanation + small change (e.g., adjust threshold with test). Explain trade-offs and show tests.
