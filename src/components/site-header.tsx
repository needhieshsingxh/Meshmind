import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { PreferenceControls, LocalText } from "./preferences";
import { Brand } from "./brand";

export function SiteHeader() {
  return <header className="site-header"><Brand/><nav aria-label="Primary navigation"><Link href="/#how-it-works"><LocalText en="How it works" hi="कैसे काम करता है"/></Link><Link href="/#security"><LocalText en="Security" hi="सुरक्षा"/></Link><Link className="nav-cta" href="/workspace"><LocalText en="Workspace" hi="कार्यस्थल"/> <ArrowUpRight size={15} aria-hidden="true"/></Link><PreferenceControls/></nav></header>;
}
