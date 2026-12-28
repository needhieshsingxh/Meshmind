"use client";

import { useId, type CSSProperties } from "react";
import { inferAgentRole, AGENT_ACCENTS, type AgentVisualRole } from "@/domain/discovery";

export type AgentAvatarState =
  | "idle"
  | "listening"
  | "planning"
  | "thinking"
  | "discovering"
  | "working"
  | "communicating"
  | "awaiting_approval"
  | "verifying"
  | "completed"
  | "failed";

export type AgentAvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_PX: Record<AgentAvatarSize, number> = {
  xs: 34,
  sm: 48,
  md: 72,
  lg: 108,
  xl: 156,
};

export function mapRunStateToAvatarState(
  runState: string | undefined,
  role: "PLANNER" | "ANALYST" | "VERIFIER" | undefined,
  options?: { paused?: boolean; approvalPending?: boolean; listening?: boolean },
): AgentAvatarState {
  if (options?.listening) return "listening";
  if (!runState) return "idle";
  if (runState === "CANCELLED") return "idle";
  if (runState === "FAILED" || runState === "REJECTED") return "failed";
  if (runState === "COMPLETED") return "completed";
  if (options?.approvalPending) return "awaiting_approval";
  if (options?.paused) return "idle";

  switch (runState) {
    case "QUEUED":
      return role === "PLANNER" ? "planning" : "idle";
    case "DISCOVERING":
      return role === "PLANNER" ? "discovering" : "listening";
    case "ANALYZING":
      if (role === "PLANNER") return "communicating";
      if (role === "ANALYST") return "working";
      return "idle";
    case "VERIFYING":
      if (role === "VERIFIER") return "verifying";
      if (role === "ANALYST") return "communicating";
      return "thinking";
    default:
      return "idle";
  }
}

export function avatarStateLabel(state: AgentAvatarState): string {
  switch (state) {
    case "idle": return "Idle";
    case "listening": return "Listening";
    case "planning": return "Planning";
    case "thinking": return "Thinking";
    case "discovering": return "Discovering";
    case "working": return "Working";
    case "communicating": return "Communicating";
    case "awaiting_approval": return "Awaiting approval";
    case "verifying": return "Verifying";
    case "completed": return "Completed";
    case "failed": return "Failed";
  }
}

function RoleSymbol({ role, accent }: { role: AgentVisualRole; accent: string }) {
  switch (role) {
    case "planner":
      return (
        <g stroke={accent} strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1="56" y1="105" x2="64" y2="101" />
          <line x1="56" y1="105" x2="64" y2="109" />
          <circle cx="55.5" cy="105" r="1.7" fill={accent} stroke="none" />
          <circle cx="64.5" cy="101" r="1.7" fill={accent} stroke="none" />
          <circle cx="64.5" cy="109" r="1.7" fill={accent} stroke="none" />
        </g>
      );
    case "analyst":
      return (
        <g fill={accent}>
          <rect x="55" y="106" width="2.4" height="4.5" rx="0.8" />
          <rect x="58.8" y="102.5" width="2.4" height="8" rx="0.8" />
          <rect x="62.6" y="100" width="2.4" height="10.5" rx="0.8" />
        </g>
      );
    case "researcher":
      return (
        <g stroke={accent} strokeWidth="1.4" fill="none">
          <circle cx="59" cy="104.2" r="3.4" />
          <line x1="61.5" y1="106.7" x2="64.5" y2="109.7" strokeLinecap="round" />
          <circle cx="59" cy="104.2" r="1" fill={accent} stroke="none" />
        </g>
      );
    case "verifier":
      return (
        <g stroke={accent} strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="55,105.5 58.6,109 65,101.8" />
        </g>
      );
    case "security":
      return (
        <g stroke={accent} strokeWidth="1.35" fill="none" strokeLinejoin="round">
          <path d="M60 100 L64.5 102 V106 C64.5 108.5 62.5 110 60 110.8 C57.5 110 55.5 108.5 55.5 106 V102 Z" />
          <circle cx="60" cy="105.4" r="1.2" fill={accent} stroke="none" />
        </g>
      );
    case "integrations":
      return (
        <g stroke={accent} strokeWidth="1.3" fill="none">
          <ellipse cx="60" cy="105" rx="6" ry="2.6" transform="rotate(-22 60 105)" />
          <circle cx="60" cy="105" r="1.6" fill={accent} stroke="none" />
        </g>
      );
    default:
      return (
        <g fill={accent}>
          <rect x="56.5" y="101.5" width="7" height="7" rx="2" fill="none" stroke={accent} strokeWidth="1.35" />
          <circle cx="60" cy="105" r="1.4" />
        </g>
      );
  }
}

function VisorExpression({ state, accent, glowFilter }: { state: AgentAvatarState; accent: string; glowFilter: string }) {
  switch (state) {
    case "completed":
      return (
        <g filter={glowFilter}>
          <path d="M36 62 Q43 54 50 62" stroke="#78C997" strokeWidth="4.4" strokeLinecap="round" fill="none" />
          <path d="M70 62 Q77 54 84 62" stroke="#78C997" strokeWidth="4.4" strokeLinecap="round" fill="none" />
          <path d="M53 71 Q60 76 67 71" stroke="#78C997" strokeWidth="2.4" strokeLinecap="round" fill="none" opacity="0.85" />
        </g>
      );
    case "failed":
      return (
        <g filter={glowFilter}>
          <g stroke="#F97066" strokeWidth="3.8" strokeLinecap="round">
            <line x1="38" y1="56" x2="48" y2="66" />
            <line x1="48" y1="56" x2="38" y2="66" />
            <line x1="72" y1="56" x2="82" y2="66" />
            <line x1="82" y1="56" x2="72" y2="66" />
          </g>
          <path d="M52 74 Q60 70 68 74" stroke="#F97066" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.78" />
        </g>
      );
    case "verifying":
      return (
        <g filter={glowFilter}>
          <circle cx="43" cy="60" r="6.8" fill="none" stroke={accent} strokeWidth="2.4" />
          <circle cx="43" cy="60" r="2.2" fill="#F8FAFC" />
          <circle cx="77" cy="60" r="6.8" fill="none" stroke={accent} strokeWidth="2.4" />
          <circle cx="77" cy="60" r="2.2" fill="#F8FAFC" />
          <line className="avatar-scan-line" x1="25" y1="60" x2="95" y2="60" stroke="#78C997" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
          <path d="M32 49 H38 M32 49 V55 M88 49 H82 M88 49 V55 M32 75 H38 M32 75 V69 M88 75 H82 M88 75 V69" stroke={accent} strokeWidth="1.5" opacity="0.55" />
        </g>
      );
    case "working":
      return (
        <g filter={glowFilter}>
          <rect x="35" y="54" width="16" height="9" rx="4" fill={accent} className="avatar-eye" />
          <rect x="69" y="54" width="16" height="9" rx="4" fill={accent} className="avatar-eye" />
          <rect x="38.5" y="56" width="5" height="2.4" rx="1.2" fill="#FFFFFF" opacity="0.75" />
          <rect x="72.5" y="56" width="5" height="2.4" rx="1.2" fill="#FFFFFF" opacity="0.75" />
          <rect x="38" y="71" width="44" height="3.2" rx="1.6" fill="#2A2F35" />
          <rect className="avatar-progress-bar" x="38" y="71" width="18" height="3.2" rx="1.6" fill={accent} />
        </g>
      );
    case "communicating":
      return (
        <g filter={glowFilter}>
          <rect x="36" y="53" width="14" height="11" rx="5.5" fill={accent} className="avatar-eye" />
          <rect x="70" y="53" width="14" height="11" rx="5.5" fill={accent} className="avatar-eye" />
          <circle cx="40.5" cy="56.5" r="2" fill="#FFFFFF" opacity="0.82" />
          <circle cx="74.5" cy="56.5" r="2" fill="#FFFFFF" opacity="0.82" />
          <g fill={accent} className="avatar-waveform">
            <rect x="49" y="70" width="3" height="6" rx="1.5" />
            <rect x="54" y="68" width="3" height="10" rx="1.5" />
            <rect x="59" y="66.5" width="3" height="13" rx="1.5" />
            <rect x="64" y="68.5" width="3" height="9" rx="1.5" />
            <rect x="69" y="70.5" width="3" height="5" rx="1.5" />
          </g>
        </g>
      );
    case "listening":
      return (
        <g filter={glowFilter}>
          <ellipse cx="43" cy="59" rx="8.2" ry="9.2" fill={accent} />
          <ellipse cx="77" cy="59" rx="8.2" ry="9.2" fill={accent} />
          <circle cx="40.5" cy="55.5" r="2.6" fill="#FFFFFF" opacity="0.86" />
          <circle cx="74.5" cy="55.5" r="2.6" fill="#FFFFFF" opacity="0.86" />
          <circle cx="60" cy="73" r="2.2" fill={accent} opacity="0.8" />
        </g>
      );
    case "thinking":
    case "planning":
      return (
        <g filter={glowFilter}>
          <rect x="37" y="53.5" width="12.5" height="10.5" rx="5" fill={accent} transform="translate(2 -1)" />
          <rect x="70" y="53.5" width="12.5" height="10.5" rx="5" fill={accent} transform="translate(2 -1)" />
          <circle cx="42" cy="55.5" r="1.9" fill="#FFFFFF" opacity="0.8" />
          <circle cx="75" cy="55.5" r="1.9" fill="#FFFFFF" opacity="0.8" />
          <g className="avatar-think-dots" fill={accent}>
            <circle cx="52" cy="72.5" r="2.2" />
            <circle cx="60" cy="72.5" r="2.2" />
            <circle cx="68" cy="72.5" r="2.2" />
          </g>
        </g>
      );
    case "discovering":
      return (
        <g filter={glowFilter}>
          <g className="avatar-sweep-eyes">
            <rect x="36" y="54" width="13" height="10" rx="5" fill={accent} />
            <rect x="71" y="54" width="13" height="10" rx="5" fill={accent} />
            <circle cx="42" cy="57" r="2" fill="#FFFFFF" opacity="0.8" />
            <circle cx="77" cy="57" r="2" fill="#FFFFFF" opacity="0.8" />
          </g>
          <path d="M44 72 H76" stroke={accent} strokeWidth="1.6" strokeDasharray="4 3" opacity="0.7" />
        </g>
      );
    case "awaiting_approval":
      return (
        <g filter={glowFilter}>
          <path d="M35 51 Q43 47 50 51" stroke="#E5A445" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <path d="M70 51 Q77 47 85 51" stroke="#E5A445" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <rect x="36" y="55" width="13" height="10" rx="5" fill="#E5A445" />
          <rect x="71" y="55" width="13" height="10" rx="5" fill="#E5A445" />
          <circle cx="40.5" cy="58" r="2" fill="#FFFFFF" opacity="0.82" />
          <circle cx="75.5" cy="58" r="2" fill="#FFFFFF" opacity="0.82" />
          <line x1="54" y1="72.5" x2="66" y2="72.5" stroke="#E5A445" strokeWidth="2.4" strokeLinecap="round" opacity="0.8" />
        </g>
      );
    default: // idle
      return (
        <g filter={glowFilter} className="avatar-idle-eyes">
          <rect x="36.5" y="53.5" width="13" height="12" rx="6" fill={accent} />
          <rect x="70.5" y="53.5" width="13" height="12" rx="6" fill={accent} />
          <circle cx="40.8" cy="57.2" r="2.2" fill="#FFFFFF" opacity="0.84" />
          <circle cx="74.8" cy="57.2" r="2.2" fill="#FFFFFF" opacity="0.84" />
          <path d="M55 72.5 Q60 75 65 72.5" stroke={accent} strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.45" />
        </g>
      );
  }
}

export function AgentAvatar({
  identity,
  name,
  capabilities = [],
  accentColor,
  size = "md",
  state = "idle",
  showLabel = false,
  className = "",
}: {
  identity: string;
  name?: string;
  capabilities?: readonly string[];
  accentColor?: string | null;
  size?: AgentAvatarSize;
  state?: AgentAvatarState;
  showLabel?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const role = inferAgentRole(identity, capabilities);
  const baseAccent = accentColor || AGENT_ACCENTS[identity.toLowerCase()] || "#E85D32";
  const effectiveAccent = state === "failed" ? "#F97066" : state === "completed" ? "#78C997" : state === "awaiting_approval" ? "#E5A445" : baseAccent;
  const px = SIZE_PX[size];

  const style = { "--agent-accent": effectiveAccent, width: px, height: Math.round(px * 1.07) } as CSSProperties;

  return (
    <span
      className={`mm-avatar mm-avatar-${state} mm-avatar-${size} ${className}`}
      data-agent-role={role}
      data-agent-state={state}
      role="img"
      aria-label={`${name ?? identity} agent avatar — ${avatarStateLabel(state)}`}
      style={style}
    >
      <svg viewBox="0 0 120 128" width="100%" height="100%" aria-hidden="true">
        <defs>
          {/* Matte studio ceramic shell gradient (shared across ALL Meshmind agents) */}
          <radialGradient id={`ceramic-${uid}`} cx="38%" cy="22%" r="74%">
            <stop offset="0%" stopColor="#FCFAF6" />
            <stop offset="36%" stopColor="#ECE7DE" />
            <stop offset="76%" stopColor="#CDC6BA" />
            <stop offset="100%" stopColor="#9A9387" />
          </radialGradient>
          {/* Lower ceramic rim specular bounce */}
          <linearGradient id={`rim-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
            <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="100%" stopColor={effectiveAccent} stopOpacity="0.28" />
          </linearGradient>
          {/* Anodized brushed graphite collar & ear pods */}
          <linearGradient id={`graphite-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#3B3F44" />
            <stop offset="50%" stopColor="#202326" />
            <stop offset="100%" stopColor="#111214" />
          </linearGradient>
          {/* Recessed obsidian glass visor */}
          <linearGradient id={`visor-${uid}`} x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stopColor="#1B1E23" />
            <stop offset="45%" stopColor="#0C0E11" />
            <stop offset="100%" stopColor="#15181C" />
          </linearGradient>
          {/* Subtle glass diagonal sheen */}
          <linearGradient id={`glass-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.2" />
            <stop offset="35%" stopColor="#FFFFFF" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <filter id={`glow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Grounded ambient-occlusion contact shadow */}
        <ellipse className="avatar-shadow" cx="60" cy="121" rx="31" ry="5" fill="#000000" opacity="0.34" />

        {/* Dynamic signal / radar rings (state-driven) */}
        {(state === "listening" || state === "communicating") && (
          <g fill="none" stroke={effectiveAccent} strokeWidth="1.8" className="avatar-wave-rings">
            <path d="M12 52 Q6 61 12 70" strokeLinecap="round" opacity="0.65" />
            <path d="M108 52 Q114 61 108 70" strokeLinecap="round" opacity="0.65" />
            <path d="M6 47 Q0 61 6 75" strokeLinecap="round" opacity="0.3" />
            <path d="M114 47 Q120 61 114 75" strokeLinecap="round" opacity="0.3" />
          </g>
        )}
        {state === "discovering" && (
          <circle className="avatar-radar-ring" cx="60" cy="20" r="10" fill="none" stroke={effectiveAccent} strokeWidth="1.6" />
        )}

        <g className="avatar-body">
          {/* Top micro-antenna stem & state beacon LED */}
          <rect x="57.5" y="16" width="5" height="12" rx="2.5" fill={`url(#graphite-${uid})`} />
          <circle cx="60" cy="14" r="4.6" fill={`url(#graphite-${uid})`} />
          <circle className="avatar-beacon" cx="60" cy="14" r="2.7" fill={effectiveAccent} filter={`url(#glow-${uid})`} />

          {/* Left & Right machined graphite acoustic ear pods */}
          <rect x="14" y="47" width="11" height="27" rx="5.5" fill={`url(#graphite-${uid})`} />
          <rect x="16" y="52" width="2.4" height="17" rx="1.2" fill={effectiveAccent} opacity="0.82" />
          <rect x="95" y="47" width="11" height="27" rx="5.5" fill={`url(#graphite-${uid})`} />
          <rect x="101.6" y="52" width="2.4" height="17" rx="1.2" fill={effectiveAccent} opacity="0.82" />

          {/* Anodized graphite floating collar / pedestal body */}
          <rect x="37" y="92" width="46" height="22" rx="11" fill={`url(#graphite-${uid})`} />
          <ellipse cx="60" cy="95" rx="22" ry="4" fill="#0B0C0E" opacity="0.55" />
          {/* Subtle role-symbol badge recessed into collar */}
          <rect x="49.5" y="97.5" width="21" height="15" rx="4.5" fill="#101214" stroke="#3E4347" strokeWidth="1" />
          <RoleSymbol role={role} accent={effectiveAccent} />

          {/* Shared sculpted matte-ceramic head shell */}
          <rect x="21" y="26" width="78" height="69" rx="31" fill={`url(#ceramic-${uid})`} />
          {/* Studio rim light overlay */}
          <rect x="21" y="26" width="78" height="69" rx="31" fill={`url(#rim-${uid})`} />
          {/* Top-left matte ceramic highlight */}
          <ellipse cx="45" cy="34" rx="16" ry="5.5" fill="#FFFFFF" opacity="0.5" transform="rotate(-9 45 34)" />
          {/* Recessed dark graphite visor bezel */}
          <rect x="28.5" y="42.5" width="63" height="39.5" rx="19" fill={`url(#graphite-${uid})`} />
          {/* Curved obsidian glass screen */}
          <rect x="31" y="44.8" width="58" height="35" rx="17" fill={`url(#visor-${uid})`} />
          {/* State-reactive optical face */}
          <VisorExpression state={state} accent={effectiveAccent} glowFilter={`url(#glow-${uid})`} />
          {/* Diagonal glass specular streak */}
          <path d="M35 51 C44 45 57 45 72 47 L42 75 C35 72 32 63 35 51 Z" fill={`url(#glass-${uid})`} pointerEvents="none" />
          {/* Fine outer ceramic bezel contour */}
          <rect x="21.5" y="26.5" width="77" height="68" rx="30.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.24" strokeWidth="1" />
        </g>
      </svg>
      {showLabel && <span className="mm-avatar-caption">{avatarStateLabel(state)}</span>}
    </span>
  );
}
