import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { PreferenceControls, LocalText } from "./preferences";
import { Brand } from "./brand";

export function SiteHeader() {
  return (
    <header className="site-header">
      <Brand />
      <nav aria-label="Primary navigation">
        <Link href="/#product"><LocalText en="Product" hi="उत्पाद" /></Link>
        <Link href="/#how-it-works"><LocalText en="How it works" hi="कैसे काम करता है" /></Link>
        <Link href="/#agents"><LocalText en="Agents" hi="एजेंट" /></Link>
        <Link href="/#security"><LocalText en="Security" hi="सुरक्षा" /></Link>
        <Link href="/workspace?entry=login"><LocalText en="Sign in" hi="साइन इन" /></Link>
        <Link className="nav-cta" href="/workspace?entry=signup">
          <LocalText en="Get started" hi="शुरू करें" /> <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
        <PreferenceControls />
      </nav>
    </header>
  );
}
