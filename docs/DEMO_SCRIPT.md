# Meshmind — demo video draft (target 2m45s, confirm portal cap)
Audience: nontechnical judges want the problem and impact; technical judges want actual proof. Start on the app, not a slide or logo. Use your own voice. Record a real completed mission and all three attack scenarios, showing actual evidence. Use voice-over if needed, never fabricated results.

| Time | Show | Suggested spoken narrative |
|---|---|---|
| 0:00–0:12 | Homepage animation; open workspace | “Imagine a school needing an attendance report from multiple AI agents. One agent can claim the work is correct. But who verifies its identity, and who checks the numbers? That's why I built Meshmind.” |
| 0:12–0:32 | Mission composer, choose 75% and thorough | “The operator asks for students below 75% attendance. Meshmind doesn't send the task to whichever agent has the highest rating. It discovers eligible agents based on capabilities, permissions, identity and reputation.” |
| 0:32–0:53 | Actual mission graph, delegation, report, verification | “The planner delegates, the analyst reports, and a separate verifier recomputes the answer. We get 77.5% weighted attendance, three flagged records and one unknown denominator. The agents gain reputation only after the proof passes.” |
| 0:53–1:12 | Evidence, Attack Lab impersonation | “Now suppose another agent signs a message pretending to be the analyst. The registered public key doesn't match the signature. A replay of a valid signed message is also rejected. Neither identity gets credit.” |
| 1:12–1:33 | Fake-review scenario, actual stored decisions | “What if several synthetic identities try to inflate a reputation? Reviews need verified shared work, distinct participants and a unique review. These attempts are refused; the score stays unchanged.” |
| 1:33–1:55 | Bad work scenario, independent checks, actual score delta | “A legitimate agent can sign a wrong report too. A signature proves identity, not correctness. The verifier catches the wrong result and the ledger records minus fifteen for the responsible analyst.” |
| 1:55–2:15 | What-if threshold, result Q&A, decision inbox | “The operator can compare thresholds without changing the original evidence, ask grounded questions, and inspect failed decisions instead of digging through raw logs.” |
| 2:15–2:34 | Revocation, start a fresh run and stop it | “The person stays in control. They can revoke agent access and stop an ongoing mission. Cancelled work cannot earn credit, even if a live model responds later.” |
| 2:34–2:45 | Homepage or final successful result + repo/demo link | “Meshmind makes collaboration inspectable: identity, evidence and accountable reputation. This is a synthetic demonstration, not a production student-data system. The code and attack reproduction instructions are included.” |

### Recording method
- 1080p, 30fps, browser at readable zoom; crop notifications, bookmarks, address query parameters and secrets. Use a fresh demo session with enough remaining runs.
- Speak at a natural pace (~130–145 words/min); pause after the hook and before the attack verdicts. Don't recite buttons or architecture acronyms. Use screen highlighting or zoom in editing only to guide attention.
- Record separate short screen takes for each real mission, then use your own recorded audio. Cut waiting time between states transparently without changing the order or faking outcomes. Keep labels/actual data visible; no loud background music needed.
- Record backup offline fixture walkthrough in case live provider fails. Only show live mode as live if the real Groq call passed. If you show signup or connectors, identify controlled synthetic access and do not claim real Google Drive or other OAuth.
- Export MP4, check audio and captions; view it signed-out as a judge. Add URL to submission only after access is verified.

### 15-minute finalist preparation
Explain why independent verification is necessary, Ed25519 registered public key and canonical signing, nonce uniqueness, session ownership and transaction-based credit, cancellation lease, and the synthetic scope. Demonstrate a small change: threshold or verification depth + matching test; do not change verified trust rules mid-demo.
