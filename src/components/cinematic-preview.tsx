"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { AgentAvatar, type AgentAvatarState } from "./agent-avatar";

export type WalkthroughStep = {
  phase: string;
  identity: string;
  name: string;
  role: string;
  accentColor: string;
  activity: string;
  detail: string;
  avatarState: AgentAvatarState;
  evidence: { label: string; value: string }[];
};

/**
 * Interactive 3D-perspective collaboration showcase powered by the shared Meshmind
 * ceramic-and-graphite AgentAvatar system. Autoplays smoothly and respects reduced motion.
 */
export function CinematicPreview({ steps }: { steps: [WalkthroughStep, WalkthroughStep, WalkthroughStep] }) {
  const container = useRef<HTMLElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const [interaction, setInteraction] = useState(0);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [documentVisible, setDocumentVisible] = useState(true);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const update = () => setMotionAllowed(query.matches);
    const visibility = () => setDocumentVisible(document.visibilityState === "visible");
    update();
    visibility();
    query.addEventListener("change", update);
    document.addEventListener("visibilitychange", visibility);
    const observer = new IntersectionObserver(entries => setVisible(entries[0]?.isIntersecting ?? false), { threshold: 0.15 });
    if (container.current) observer.observe(container.current);
    return () => {
      query.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
      observer.disconnect();
    };
  }, []);

  const motion = motionAllowed && visible && documentVisible;
  useEffect(() => {
    if (!motion) return;
    const timer = setTimeout(() => setSelected(index => (index + 1) % steps.length), 3200);
    return () => clearTimeout(timer);
  }, [motion, selected, interaction, steps.length]);

  function select(index: number) {
    setSelected(index);
    setInteraction(v => v + 1);
  }

  function tilt(event: PointerEvent<HTMLDivElement>) {
    if (!board.current || !motionAllowed || event.pointerType !== "mouse") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    board.current.style.setProperty("--rotate-y", (x * 7).toFixed(1) + "deg");
    board.current.style.setProperty("--rotate-x", (-y * 6).toFixed(1) + "deg");
  }

  function resetTilt() {
    board.current?.style.setProperty("--rotate-y", "0deg");
    board.current?.style.setProperty("--rotate-x", "0deg");
  }

  const step = steps[selected];

  return (
    <section
      className="hero-stage-shell"
      ref={container}
      aria-label="Interactive three-agent collaboration preview"
      data-motion={motion ? "on" : "off"}
    >
      <div className="hero-stage-header">
        <div>
          <span className="hero-stage-kicker">Autonomous team collaboration</span>
          <h2>Signed multi-agent workflow</h2>
        </div>
        <span className="hero-stage-badge">
          <ShieldCheck size={14} aria-hidden="true" /> Verified handoffs
        </span>
      </div>

      <div className="hero-stage-viewport" onPointerMove={tilt} onPointerLeave={resetTilt}>
        <div className="hero-stage-board" ref={board}>
          <div className="hero-stage-grid" aria-hidden="true" />
          <div className="hero-stage-ring ring-outer" aria-hidden="true" />
          <div className="hero-stage-ring ring-inner" aria-hidden="true" />

          <svg className="hero-stage-wires" viewBox="0 0 600 320" preserveAspectRatio="none" aria-hidden="true">
            <path
              d="M 155 150 C 215 150, 235 88, 300 88"
              className={selected >= 1 ? "wire wire-active" : "wire"}
            />
            <path
              d="M 300 88 C 365 88, 385 150, 445 150"
              className={selected === 2 ? "wire wire-active wire-verify" : "wire"}
            />
            <path
              d="M 155 170 C 260 250, 340 250, 445 170"
              className={selected === 2 ? "wire wire-return" : "wire wire-subtle"}
            />
          </svg>

          <div className="hero-agents-row">
            {steps.map((item, index) => {
              const isCurrent = selected === index;
              const liveState: AgentAvatarState = isCurrent
                ? item.avatarState
                : selected > index
                  ? "completed"
                  : "idle";
              return (
                <button
                  key={item.identity}
                  type="button"
                  onClick={() => select(index)}
                  aria-pressed={isCurrent}
                  className={`hero-agent-node hero-agent-${index} ${isCurrent ? "is-current" : ""}`}
                >
                  <div className="hero-avatar-pedestal">
                    <AgentAvatar
                      identity={item.identity}
                      name={item.name}
                      accentColor={item.accentColor}
                      size="lg"
                      state={liveState}
                    />
                  </div>
                  <div className="hero-agent-meta">
                    <span className="hero-agent-role" style={{ color: item.accentColor }}>{item.role}</span>
                    <strong>{item.name}</strong>
                    <span className="hero-agent-activity">{item.activity}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="hero-handoff-strip" aria-hidden="true">
            <span className={selected === 0 ? "is-on" : ""}>Plan & discover</span>
            <ArrowRight size={13} />
            <span className={selected === 1 ? "is-on" : ""}>Signed delegate</span>
            <ArrowRight size={13} />
            <span className={selected === 2 ? "is-on" : ""}>Verify & credit</span>
          </div>
        </div>
      </div>

      <div className="hero-stage-footer" aria-live={motion ? "off" : "polite"}>
        <div className="walkthrough-tabs" aria-label="Workflow stages">
          {steps.map((item, index) => (
            <button
              type="button"
              key={item.phase}
              onClick={() => select(index)}
              aria-pressed={selected === index}
              className={selected === index ? "stage-current" : ""}
            >
              {item.phase}
            </button>
          ))}
        </div>
        <p className="hero-stage-detail">{step.detail}</p>
        <dl className="hero-stage-evidence">
          {step.evidence.map(ev => (
            <div key={ev.label}>
              <dt>{ev.label}</dt>
              <dd>{ev.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
