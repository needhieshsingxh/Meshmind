"use client";

import dynamic from "next/dynamic";
import { Component, type ReactNode, useEffect, useRef, useState } from "react";

const HeroScene = dynamic(() => import("./hero-scene"), { ssr: false });

class SceneBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function CinematicPreview({ fallback }: { fallback: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 650px) and (prefers-reduced-motion: no-preference)");
    const update = () => setEnabled(query.matches);
    update();
    query.addEventListener("change", update);
    const observer = new IntersectionObserver(entries => setVisible(entries[0]?.isIntersecting ?? false), { rootMargin: "80px" });
    if (container.current) observer.observe(container.current);
    return () => { query.removeEventListener("change", update); observer.disconnect(); };
  }, []);
  return <div ref={container} className="cinematic-preview">
    {enabled && visible && !paused ? <SceneBoundary fallback={fallback}>
      <div className="scene-canvas" aria-hidden="true"><HeroScene active={visible} fallback={fallback}/></div>
    </SceneBoundary> : fallback}
    <div className="scene-meta"><span>AGENT NETWORK · CONCEPT VISUALIZATION</span>{enabled && <button type="button" onClick={() => setPaused(v => !v)}>{paused ? "Enable motion" : "Pause motion"}</button>}</div>
  </div>;
}
