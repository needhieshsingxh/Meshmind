"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Network, ChartNoAxesCombined, ShieldCheck, Pause, Play, ChevronRight } from "lucide-react";

export type WalkthroughStep = {
  phase: string;
  name: string;
  role: string;
  activity: string;
  detail: string;
  evidence: { label: string; value: string }[];
};
const icons = [Network, ChartNoAxesCombined, ShieldCheck] as const;

/**
 * One interactive graph for the static, animated, paused, and mobile states.
 * Each stage is a read-only explanation of a computed synthetic fixture, not a live run.
 */
export function CinematicPreview({ steps }: { steps: [WalkthroughStep, WalkthroughStep, WalkthroughStep] }) {
  const container = useRef<HTMLElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [documentVisible, setDocumentVisible] = useState(true);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const update = () => setMotionAllowed(query.matches);
    const visibility = () => setDocumentVisible(document.visibilityState === "visible");
    update(); visibility();
    query.addEventListener("change", update);
    document.addEventListener("visibilitychange", visibility);
    const observer = new IntersectionObserver(entries => setVisible(entries[0]?.isIntersecting ?? false), { threshold: .2 });
    if (container.current) observer.observe(container.current);
    return () => {
      query.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
      observer.disconnect();
    };
  }, []);
  const motion = playing && motionAllowed && visible && documentVisible;
  useEffect(() => {
    if (!motion) return;
    const timer = setInterval(() => setSelected(index => (index + 1) % steps.length), 3400);
    return () => clearInterval(timer);
  }, [motion, steps.length]);

  function select(index: number) {
    setPlaying(false);
    setSelected(index);
  }
  function tilt(event: PointerEvent<HTMLDivElement>) {
    if (!board.current || !motionAllowed || event.pointerType !== "mouse") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - .5;
    const y = (event.clientY - bounds.top) / bounds.height - .5;
    board.current.style.setProperty("--rotate-y", (x * 5).toFixed(1) + "deg");
    board.current.style.setProperty("--rotate-x", (-y * 5).toFixed(1) + "deg");
  }
  function resetTilt() {
    board.current?.style.setProperty("--rotate-y", "0deg");
    board.current?.style.setProperty("--rotate-x", "0deg");
  }
  const step = steps[selected];

  return <section className="network-walkthrough" ref={container} aria-label="Interactive attendance mission walkthrough" data-motion={motion ? "on" : "off"}>
    <header className="walkthrough-bar">
      <div><span className="walkthrough-kicker">Synthetic mission</span><h2>Attendance analysis</h2></div>
      {motionAllowed && <button className="walkthrough-control" type="button" onClick={() => setPlaying(value => !value)} aria-label={playing ? "Pause walkthrough" : "Play walkthrough"}>
        {playing ? <Pause size={15} aria-hidden="true"/> : <Play size={15} aria-hidden="true"/>}
        <span>{playing ? "Pause" : "Play"}</span>
      </button>}
    </header>
    <div className="walkthrough-stage" onPointerMove={tilt} onPointerLeave={resetTilt}>
      <div className="walkthrough-board" ref={board}>
        <div className="walkthrough-grid" aria-hidden="true"/>
        <div className="walkthrough-orbit orbit-a" aria-hidden="true"/>
        <div className="walkthrough-orbit orbit-b" aria-hidden="true"/>
        <div className={"walk-edge edge-delegate " + (selected >= 1 ? "edge-on" : "")} data-flow={selected === 1 && motion ? "on" : "off"} aria-hidden="true"><span className="edge-packet"/><span className="edge-caption">Delegate</span></div>
        <div className={"walk-edge edge-report " + (selected === 2 ? "edge-on" : "")} data-flow={selected === 2 && motion ? "on" : "off"} aria-hidden="true"><span className="edge-packet"/><span className="edge-caption">Report</span></div>
        {steps.map((item, index) => {
          const Icon = icons[index];
          return <button key={item.phase} className={"walk-node walk-node-" + index + (selected === index ? " walk-current" : "")} type="button" onClick={() => select(index)} aria-pressed={selected === index} aria-label={item.name + ", " + item.role + ": " + item.activity}>
            <span className="walk-node-icon"><Icon size={22} strokeWidth={1.6} aria-hidden="true"/></span>
            <span className="walk-node-content"><span className="walk-node-role">{item.role}</span><strong>{item.name}</strong><span className="walk-node-action">{item.activity}</span></span>
            <ChevronRight className="walk-node-arrow" size={16} aria-hidden="true"/>
          </button>;
        })}
      </div>
    </div>
    <div className="walkthrough-info" aria-live={motion ? "off" : "polite"}>
      <div className="walkthrough-tabs" aria-label="Mission stages">
        {steps.map((item, index) => <button type="button" key={item.phase} onClick={() => select(index)} aria-pressed={selected === index} className={selected === index ? "stage-current" : ""}>{item.phase}</button>)}
      </div>
      <p className="walkthrough-description">{step.detail}</p>
      <dl className="walkthrough-evidence">{step.evidence.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>
    </div>
  </section>;
}
