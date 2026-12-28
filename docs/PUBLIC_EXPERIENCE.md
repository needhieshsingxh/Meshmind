# Public product experience — homepage and account access

Status: requested additions. Plan only; implementation gated by core functionality, security evidence and submission deadline. The hackathon permits only synthetic data/test accounts. Do not collect real names, real student data, real email addresses or reused real passwords; agents never send emails/contact people or spend money/post on public sites. No fake testimonials, metrics, customers or "production-ready" claims.

## Homepage (public landing route /)
Original premium carbon-and-orange brand with matching warm ivory light theme; use Space Grotesk/IBM Plex Mono and a distinctive graphic-led composition. No generic SaaS gradient, stock robot render, oversized rounded card grid, or copy of existing product.
- Header: meshmind brand, How it works, Security, Sign in, Try demo. Responsive navigation; only working links.
- Hero: concise customer benefit (e.g. "Delegate the work. Verify the result."), one short explanation, main CTA "Try interactive demo" and secondary "Create demo account". Large atmospheric but legible original network topology preview made with app components/graphic, with explicit "Preview" label and no fake live metrics. Keep first viewport useful.
- Product story: a three-step goal → trusted agents → verified result narrative, with actual UI evidence once functional. Demonstrate synthetic attendance workflow and useful report/action output.
- Trust/security section: explain identity, evidence-based reputation and human control plainly, with link to working Attack Lab. Do not claim absolute security or compliance.
- Footer: source/documentation link when authorized to share, synthetic demo/privacy notice and working navigation; no fabricated logos, partners, reviews, or policy promises.
- Theme and language affordances across entry/auth/workspace (if implemented). Keyboard/mobile responsive, visible focus, contrast. Demo fastest path: no registration mandatory for judges.

## Sign-up/sign-in
MVP has an isolated opaque demo session as described in ARCHITECTURE. Add managed Supabase Auth only after session ownership and abuse controls are verified:
- Sign up and log in are clearly labeled "Demo account". Use generated synthetic identity / test-only username and password, not real email or personal data; note not to reuse a password. If mapping a username to a synthetic non-deliverable email, validate provider behavior and server-only admin creation/confirmation before enabling. Never send actual emails or turn off verification for real users. Create new test identities only with an approved demo access gate and bounded provisioning; if integration unavailable, keep guest demo fully functional and don't present fake signup.
- Use managed password hashing/session handling and vetted provider practices rather than implementing insecure password storage. Keep privileged Supabase admin/secret key server-only, never use it in the browser; validate origin, rate limit signup/signin, protect against bots and enumeration, scope every workspace/run to authenticated owner/session, logout and expiry. Never log credentials/tokens. No OAuth, payment, real account recovery or public unbounded signup in hackathon scope.
- Guest "Try demo" creates isolated bounded synthetic session and goes to workspace without requiring signup; CTA and task flow accessible to judges. Use deterministic fixture by default for open demo or gated live inference after quotas verified.
- Return to product after reload, keep only own run history, preferences and saved synthetic tasks. Auth does not replace server-side authorization or RLS/grants.
- Formal real-user sign-up, email confirmation and secure account recovery may be post-hackathon enhancements subject to explicit user authorization and suitable privacy/abuse protections.

## Gate tests
Homepage responsive/keyboard, working CTA, no personal data; demo session isolation; gated test signup/sign-in/out with invalid credentials and cross-session denial; no secret leaks; no registration required for judges; resource limits; actual features shown match deployment; no nonfunctional buttons. Prioritize functional demo if deadline tight.

References:
https://supabase.com/docs/reference/javascript/auth-admin-createuser
https://supabase.com/docs/guides/auth/auth-anonymous
https://supabase.com/docs/guides/auth/rate-limits

## Approved cinematic visual refinement (27 Dec 2026)
Inspired by the motion/lighting quality of the Nexa reference (https://dribbble.com/shots/26152814-Nexa-Ai-Agents-Landing-page-web-design-3D-Animation), not its layout, assets or branding. Build original carbon/orange agent objects and connection pulses, optional scroll storytelling and a lightweight fallback. Dark/ivory identity remains consistent with DESIGN. Lazy-load a scene only after the core mission is complete; prefer reduced motion and a lightweight mobile representation. The foundation landing route is not the final cinematic design. Do not show signed/live activity unless actually supported. The final voice feature will need a narrowly scoped microphone permissions policy; it remains disabled at baseline.

## Revised motion direction (user feedback)
The detached WebGL sculpture was rejected as decorative and unrelated to the static design. Use one graph-first composition: three readable, clickable agent nodes with actual fixture team selection, directed connection pulses, synchronized stage explanations and evidence, subtle pointer-reactive depth, and a pause/play control. Static, mobile, paused and reduced-motion views preserve the same nodes, topology, and information. No unrelated floating objects, misleading live data or WebGL dependency. Prioritize usability over animation complexity.

### Autoplay refinement (user feedback)
Remove the separate pause/play control. While visible, motion automatically cycles every 3 seconds (previously 3.4 seconds); clicking a node or stage selects it and restarts that stage's cycle. Connection packets move in 1.5 seconds (previously 1.8 seconds). Preserve browser reduced-motion preference, keyboard selection and offscreen/background suspension. No change to workspace stop controls or mission execution.


## 28 December: product-first change (current)
This supersedes earlier demo-first signup proposals. Homepage uses Create Account and Sign in as main actions, a subtle demo link, and the original animated illustration. /workspace requires a verified product account, /demo is synthetic guest-only with separate reset; /preview remains read-only. Supabase public email signup + Confirm Email is required. No admin key for real signups. Product users cannot execute guest attacks or reset their account through demo. No password recovery UI yet.
