# Meshmind visual and interaction system

Status: proposed direction, intentionally opinionated. Product reference: a professional mission-control workspace, not a copy of another product. Build functional desktop first and responsive mobile before delivery.

## Brand
Meshmind / Intelligence works better together. Editorial, calm, technical, trustworthy. Light canvas with dark graphite navigation, thin structural lines, teal active/verified accents and red/amber only for actual warnings. No gradients, sparkles, neon, excessive pill badges, glass effects, decorative fake statistics, robot art, or unnecessary intro hero on the workspace. Use a compact original mesh-node logomark (CSS/line icon) and restrained micro-interactions.

## Token proposal
Canvas #F5F6F4, surface #FFFFFF, ink #172623, muted #52645F, border #DCE3DF, brand #0F766E, verified #087F5B, warning #92400E, danger #B42318, dark nav #172623. Check WCAG contrast rather than trusting color by name; never use color alone. Text 14-16px, section heading 18-22px, page title 26-32px; Geist or a system sans plus monospace for IDs and event evidence. Use 4/8/12/16/24/32 spacing, ~8px corners, only subtle shadow on foreground overlay, no nested card walls. Tabular numbers for scores/counts. All tokens via CSS variables.

## Workbench (primary judge path)
- Left 212px navigation: brand, Workbench, Agents, Attack Lab, status/mode. On mobile compact header and menu.
- Main upper strip: mission name, actual run state, Start Mission / Stop / Reset, live/fixture indicator. Before launch show a short task and synthetic-data note. No filler metrics.
- Main center: compact workflow graph (planner -> selected analyst and verifier; directed data handoff; connected result), plus chronological event list. Agent nodes display actual state/score/capability and are keyboard-selectable. Show loading, success, rejected, cancelled states. Provide accessible list representation of graph.
- Right detail panel: selected agent or event, capability/rank reason, permissions, fingerprint, verification status and evidence; finish with fit-to-screen result summary, flagged IDs and expected/actual checks. On mobile stack panels, keep stop reachable.
- A run event is a record from persisted server state, not an animated pretend event. Use animation only on actual state transitions. Avoid auto-scroll if user inspects earlier event.

## Agent directory
Semantic table/list, searchable capability and state filters, score sorted with stable tie-break, detail panel containing key fingerprint and ledger with cause and delta. Include independent agent candidates and synthetic owner identity. No arbitrary self-review action.

## Attack Lab
Use three clearly separated scenarios with start control, one-sentence threat, explicit run state, details of actual attempted assertion, received evidence and decision, before/after attacker + target score, residual risk. If attack succeeded, report it plainly. Reset only the isolated scenario, not other sessions. Add 'Replay last evidence' from real records, not simulation theater.

## Definition of visual done
- Browser inspect at 1440x900, 768x1024 and 390x844; no clipping, tiny text, overflow, buried Stop or inaccessible graph.
- Keyboard-only navigation, visible focus, logical headings, aria labels for icon-only controls, reduced motion, meaningful status announcements, contrast checks.
- Empty, pending, error, rate-limit, cancellation and stale state handled. No dummy buttons, duplicate headings, decorative numerals, meaningless badges.
- Verify actual API data drives every displayed metric. Record demo at 1080p after zoom/readability check. Screenshot before/after key flows; fix visible issues before polish is considered complete.
