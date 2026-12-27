# Meshmind visual and interaction system — approved direction

Status: user approved the carbon-and-orange engineering console direction after rejecting the first light/teal dashboard. The generated concept images are illustrative design references, not screenshots of a working application; their sample values must never be hardcoded or presented as test results.

## Brand
meshmind / Intelligence works better together. A precise industrial network engineering instrument, with the graph as its main workspace. Premium, focused and calm; original design informed by workflow canvases and observability products, not a recreation of another interface. A small original three-node mark, lowercase wordmark and compact top navigation. No generic AI dashboard sidebar/card grid, gradients, neon, glowing blobs, glass, robot avatars, decorative statistics, filler copy or unnecessary badges.

## Visual tokens
- Carbon canvas #101112; charcoal surface #202224; elevated inspector #181A1C; chalk text #F1EFEA; muted text #A9ADAC; structural line #373B3C.
- Signal burnt orange #E85D32 for active routing and run controls (use a dark label on filled orange; check contrast); verified green #78C997 only on evidence actually passed; threat red #F97066 for rejected events with icons/text; never rely on color alone.
- Space Grotesk for headings and UI, IBM Plex Mono for IDs, timestamps, fingerprint, evidence and scores; verified available fonts or local/system fallbacks. Keep body text legible, not all monospace. 4/8/12/16/24/32 spacing; square-ish 4–6px corners; subtle thin rules; no decoration-only shadows or visuals.
- Use accessible contrast, focus rings and reduced motion; graph dots/crosshairs low contrast, only data-bearing edges and nodes prominent.

## Network workspace (primary screen)
- Compact horizontal application bar: wordmark; Network, Agents, Attack lab; mode/status label. History accessible from run selector or inline list; no oversized navigation or marketing hero.
- Mission bar: actual selected task, run ID and execution mode; start / stop / reset as appropriate to state. Stop visible during an active task, disabled/hidden with meaningful reason when terminal.
- Center canvas dominates width (~65–72% on desktop) and height. Render agents as visually distinct circular or geometric nodes, not cards. Atlas discovers candidates, delegates to selected analyst, analyst submits to independent verifier, verifier returns result. Dim nonselected candidates and label their actual discovery status; do not draw a fake relationship. Orange indicates active actual edges; completed edges become quiet; green for verified result. Node label, role and state readable. Animate only persisted real transition, reduced-motion supported.
- Right inspector (~28–35%): selected agent or event, role, owner, permissions, key fingerprint, signature verification, selection rationale, expected/observed checks, and relevant score before/after. A single flat pane with structural separators, not nested cards. Display a meaningful empty/pending state until evidence exists.
- Lower activity timeline: actual event records, timestamps, concise action and reason, horizontally on wide screens or compact vertical rows on mobile. Selecting events reveals associated evidence. Preserve human ability to inspect old events.
- Result view: evidence-backed attendance summary, flagged students, counts and denominator, verification status; only show values returned by the engine. Make it easy to open result after completion. Provide keyboard-operable equivalent list for graph.

## Agent directory
Dense legible rows rather than tiled cards; search/filter capability and status; profile detail inspector shows owner, public key fingerprint, permissions, reputation and ledger. Actual values from server only. No action that grants unearned reputation.

## Attack lab
Same top navigation, compact three-case selector (impersonation, fake reviews, bad work), investigation canvas, actual event timeline, evidence inspector. Show who attempted what, the exact rejection/acceptance reason, expected vs observed data, before/after scores for identified attacker and target, and residual limitations. For bad work, make the distinction between valid signature and invalid work explicit. If attack succeeds, report honestly. Run/Reset use isolated test fixture and same policy path. Use consistent graph node grammar across both screens; generated images may vary in shapes, but final UI must not.

## Definition of done
- Browser inspect 1440x900, 768x1024, 390x844; readable typography, responsive panels, no clipping, Stop accessible. Use graph fallback list for smaller displays.
- Keyboard navigation, focus, contrast, reduced motion, status announcements, empty/pending/error/rate-limit/cancel states. No inert controls or decorative numbers.
- Use brief user-oriented text; evidence labels only when useful. No fake activity, timestamps, score changes or attack results. All metrics and outcomes derive from actual run state, with fixture vs live labeled.
- Verify UI screenshots and interactive paths. Final demo video shows actual app, not concept images.

## Visual research reference principles
- Dribbble: https://dribbble.com/shots/26567993-AI-Workflow-Builder-Dark-UI — restrained dark canvas and action highlights.
- Behance: https://www.behance.net/gallery/248101989/Netra-Network-Monitoring-Dashboard-Design — contrast and technical visual identity.
- Grafana: https://grafana.com/products/cloud/ — topology and contextual evidence inspection.
- Langfuse: https://langfuse.com/integrations/other/inferable — trace timeline and real event chronology.
No source interface or assets are to be copied. Build the original Meshmind composition described here.
