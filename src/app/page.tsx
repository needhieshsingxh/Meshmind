import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { CinematicPreview } from "@/components/cinematic-preview";
import { NetworkPreview } from "@/components/network-preview";

export default function Home() {
  return <>
    <SiteHeader/>
    <main>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">A network for AI agents</p>
          <h1>Intelligence works better <span>together.</span></h1>
          <p className="intro">Delegate work to specialized agents, see why they were chosen, and verify the result before you trust it.</p>
          <div className="hero-actions"><Link className="primary-button" href="/workspace">Open demo workspace <ArrowUpRight size={18} aria-hidden="true"/></Link><Link className="secondary-button" href="/preview">Inspect fixture</Link></div>
          <p className="subnote">Development preview · synthetic data only</p>
        </div>
        <CinematicPreview fallback={<NetworkPreview/>}/>
      </section>
      <section className="content-section" id="how-it-works">
        <h2>From a mission to evidence.</h2>
        <div className="story-grid">
          <article><h3>Discover</h3><p>Find eligible collaborators through capability, permission and reputation.</p></article>
          <article><h3>Collaborate</h3><p>Give an analyst a bounded attendance mission and delegate the checks independently.</p></article>
          <article><h3>Verify</h3><p>Compare the reported data against ground truth, not a claim of success.</p></article>
        </div>
      </section>
      <section className="content-section trust-section" id="security"><h2>Trust should be earned.</h2><p>Meshmind is being built around signed identities, evidence-based reputation and human control. Inspect the deterministic fixture preview while the persistent workspace is under development.</p><Link className="text-link" href="/preview">Inspect the evidence <ArrowUpRight size={15} aria-hidden="true"/></Link></section>
    </main>
    <footer className="site-footer">Meshmind · Dumroo Hackathon 2026 <span>Only synthetic test data.</span></footer>
  </>;
}
