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
          <p className="intro"><LocalText en="Turn attendance records into decisions you can verify. Meshmind assembles the right agents, analyzes your data and checks their work independently." hi="अपने उपस्थिति रिकॉर्ड से सत्यापित परिणाम पाएँ। Meshmind एजेंट चुनता है, डेटा का विश्लेषण करता है और स्वतंत्र जाँच करता है।"/></p>
          <div className="hero-actions"><Link className="primary-button" href="/workspace?entry=signup"><LocalText en="Create an account" hi="खाता बनाएँ"/> <ArrowUpRight size={18} aria-hidden="true"/></Link><Link className="secondary-button" href="/workspace?entry=login"><LocalText en="Sign in" hi="साइन इन करें"/></Link></div>
          <p className="subnote"><Link className="text-link" href="/demo"><LocalText en="Try judge demo" hi="जज डेमो आज़माएँ"/></Link> · <Link className="text-link" href="/preview"><LocalText en="See sample evidence" hi="नमूना साक्ष्य देखें"/></Link></p>
        </div>
        <NetworkPreview/>
      </section>
      <section className="content-section" id="how-it-works">
        <h2><LocalText en="From a mission to evidence." hi="मिशन से साक्ष्य तक।"/></h2>
        <div className="story-grid">
          <article><h3><LocalText en="Discover" hi="खोजें"/></h3><p><LocalText en="Find eligible collaborators through capability, permission and reputation." hi="क्षमता, अनुमति और प्रतिष्ठा के आधार पर योग्य सहयोगी खोजें।"/></p></article>
          <article><h3><LocalText en="Collaborate" hi="सहयोग करें"/></h3><p><LocalText en="Import attendance data, assign an analysis and let the network delegate independent checks." hi="विश्लेषक को सीमित उपस्थिति कार्य दें और जाँच स्वतंत्र एजेंट को सौंपें।"/></p></article>
          <article><h3><LocalText en="Verify" hi="सत्यापित करें"/></h3><p><LocalText en="Compare the reported data against ground truth, not a claim of success." hi="सफलता के दावे के बजाय रिपोर्ट की वास्तविक डेटा से तुलना करें।"/></p></article>
        </div>
      </section>
      <section className="content-section trust-section" id="security"><h2><LocalText en="Trust should be earned." hi="विश्वास कमाया जाना चाहिए।"/></h2><p><LocalText en="Signed identities, independently checked reports, evidence-based reputation and human control. Your private workspace is isolated from our sample judge demonstration." hi="हस्ताक्षरित पहचान, स्वतंत्र रूप से जाँची रिपोर्ट, साक्ष्य आधारित प्रतिष्ठा और मानव नियंत्रण। नमूना कार्यस्थल खोलें या बिना लॉगिन डेटा देखें।"/></p><Link className="text-link" href="/preview"><LocalText en="Inspect the evidence" hi="साक्ष्य देखें"/> <ArrowUpRight size={15} aria-hidden="true"/></Link></section>
    </main>
    <footer className="site-footer">Meshmind <span><Link href="/demo"><LocalText en="Judge demo" hi="जज डेमो"/></Link> · <LocalText en="Privacy-first attendance intelligence." hi="गोपनीयता आधारित उपस्थिति विश्लेषण।"/></span></footer>
  </>;
}

