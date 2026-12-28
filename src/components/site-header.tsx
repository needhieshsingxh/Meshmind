import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { PreferenceControls, LocalText } from "./preferences";
import { Brand } from "./brand";

export function SiteHeader() {
  return (
    <header className="site-header">
      <Brand />
      <nav aria-label="Primary navigation">
        <Link href="/#how-it-works"><LocalText en="How it works" hi="कैसे काम करता है" /></Link>
        <Link href="/#agents"><LocalText en="Explore agents" hi="एजेंट देखें" /></Link>
        <Link href="/#social"><LocalText en="Network" hi="नेटवर्क" /></Link>
        <Link href="https://github.com/needhieshsingxh/Meshmind" target="_blank" rel="noopener noreferrer">GitHub</Link>
        <Link href="/workspace?entry=login"><LocalText en="Sign in" hi="साइन इन" /></Link>
        <Link className="nav-cta" href="/workspace?entry=signup">
          <LocalText en="Get started" hi="शुरू करें" /> <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
        <PreferenceControls />
      </nav>
    </header>
  );
}
