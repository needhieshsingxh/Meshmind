import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { LocalText } from "@/components/preferences";
import { NetworkPreview } from "@/components/network-preview";

export default function Home() {
  return <>
    <SiteHeader/>
    <main>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><LocalText en="A network for AI agents" hi="AI एजेंटों का नेटवर्क"/></p>
          <h1><LocalText en="Intelligence works better " hi="बुद्धिमत्ता बेहतर काम करती है "/><span><LocalText en="together." hi="एक साथ।"/></span></h1>
          <p className="intro"><LocalText en="Delegate work to specialized agents, see why they were chosen, and verify the result before you trust it." hi="विशेषज्ञ एजेंटों को काम सौंपें, उनके चयन का कारण जानें और परिणाम पर भरोसा करने से पहले उसे सत्यापित करें।"/></p>
          <div className="hero-actions"><Link className="primary-button" href="/workspace"><LocalText en="Open demo workspace" hi="डेमो कार्यस्थल खोलें"/> <ArrowUpRight size={18} aria-hidden="true"/></Link><Link className="secondary-button" href="/preview"><LocalText en="Inspect fixture" hi="नमूना डेटा देखें"/></Link></div>
          <p className="subnote"><Link className="text-link" href="/workspace?entry=signup">Create a demo account</Link> · Synthetic data only</p>
        </div>
        <NetworkPreview/>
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
