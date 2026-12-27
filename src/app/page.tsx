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
          <p className="subnote"><Link className="text-link" href="/workspace?entry=signup"><LocalText en="Create a demo account" hi="डेमो खाता बनाएँ"/></Link> · <LocalText en="Synthetic data only" hi="केवल नमूना डेटा"/></p>
        </div>
        <NetworkPreview/>
      </section>
      <section className="content-section" id="how-it-works">
        <h2><LocalText en="From a mission to evidence." hi="मिशन से साक्ष्य तक।"/></h2>
        <div className="story-grid">
          <article><h3><LocalText en="Discover" hi="खोजें"/></h3><p><LocalText en="Find eligible collaborators through capability, permission and reputation." hi="क्षमता, अनुमति और प्रतिष्ठा के आधार पर योग्य सहयोगी खोजें।"/></p></article>
          <article><h3><LocalText en="Collaborate" hi="सहयोग करें"/></h3><p><LocalText en="Give an analyst a bounded attendance mission and delegate the checks independently." hi="विश्लेषक को सीमित उपस्थिति कार्य दें और जाँच स्वतंत्र एजेंट को सौंपें।"/></p></article>
          <article><h3><LocalText en="Verify" hi="सत्यापित करें"/></h3><p><LocalText en="Compare the reported data against ground truth, not a claim of success." hi="सफलता के दावे के बजाय रिपोर्ट की वास्तविक डेटा से तुलना करें।"/></p></article>
        </div>
      </section>
      <section className="content-section trust-section" id="security"><h2><LocalText en="Trust should be earned." hi="विश्वास कमाया जाना चाहिए।"/></h2><p><LocalText en="Signed identities, independently checked reports, evidence-based reputation and human control. Explore the synthetic workspace or inspect the fixture without signing in." hi="हस्ताक्षरित पहचान, स्वतंत्र रूप से जाँची रिपोर्ट, साक्ष्य आधारित प्रतिष्ठा और मानव नियंत्रण। नमूना कार्यस्थल खोलें या बिना लॉगिन डेटा देखें।"/></p><Link className="text-link" href="/preview"><LocalText en="Inspect the evidence" hi="साक्ष्य देखें"/> <ArrowUpRight size={15} aria-hidden="true"/></Link></section>
    </main>
    <footer className="site-footer">Meshmind · Dumroo Hackathon 2026 <span><LocalText en="Only synthetic test data." hi="केवल नमूना परीक्षण डेटा।"/></span></footer>
  </>;
}
