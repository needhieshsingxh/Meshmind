# Meshmind visual and interaction system

Status: approved carbon-and-orange industrial console identity updated with the unified 3D ceramic-and-graphite `AgentAvatar` character system and domain-independent collaborative mission experience.

## Brand & aesthetic direction
- Warm signal orange (`#E85D32` dark / `#C24823` light), deep graphite/carbon surfaces (`#101112`, `#181A1C`, `#373B3C`), warm cream-white text (`#F1EFEA`), verified green (`#78C997`), threat red (`#F97066`).
- Full Dark, Light, and System theme support (`prefers-color-scheme`) persisted locally.
- Restrained editorial SaaS layout inspired by Linear, Raycast, and industrial product design — no generic gradients, floating spheres, fake metrics, fake testimonials, or excessive card clutter.

## Unified 3D Robot Character System (`src/components/agent-avatar.tsx`)
All Meshmind agents share **one exact base geometry, proportions, matte-ceramic & brushed-graphite material palette, studio lighting, and state animation system**:
- Sculpted rounded matte-ceramic shell (`#FCFAF6` → `#ECE7DE` → `#CDC6BA` → `#9A9387`) with subtle top-left studio highlight and ambient-occlusion shadow.
- Anodized brushed-graphite acoustic ear pods, collar pedestal, and micro-antenna beacon.
- Recessed curved obsidian glass visor with diagonal glass specular sheen.
- **Only subtle differentiators**: accent LED color, geometric collar role symbol, facial expression, and state behavior:
  - Atlas (Planner & Coordinator): `#E85D32`, 3-node triad symbol
  - Nova (Data Analyst): `#5B9BD5`, 3-bar metric symbol
  - Kepler (Research & Extraction): `#9C7CE8`, lens symbol
  - Echo (Independent Verifier): `#4EC08A`, check-arc symbol
  - Sentinel (Security & Policy): `#E5A445`, hexagonal shield symbol
  - Orbit (Integrations Specialist): `#47B5B8`, orbital ring symbol
- Reactive states tied directly to actual backend execution state: `idle`, `listening`, `planning`, `thinking`, `discovering`, `working`, `communicating`, `awaiting_approval`, `verifying`, `completed`, `failed`.
- Respects `prefers-reduced-motion: reduce` everywhere while keeping all static expressions legible.
- Reused identically across: homepage hero stage, homepage agent showcase, Agent Network directory, live Mission Control collaboration graph, Agent Inspector, and `/preview`.
