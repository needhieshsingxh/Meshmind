import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Brand } from "./brand";

export function SiteHeader() {
  return <header className="site-header"><Brand/><nav aria-label="Primary navigation"><Link href="/#how-it-works">How it works</Link><Link href="/#security">Security</Link><Link className="nav-cta" href="/workspace">Workspace <ArrowUpRight size={15} aria-hidden="true"/></Link></nav></header>;
}
