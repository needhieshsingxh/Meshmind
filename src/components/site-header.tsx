import Link from "next/link";
import { Brand } from "./brand";

export function SiteHeader() {
  return <header className="site-header"><Brand/><nav aria-label="Primary navigation"><Link href="/#how-it-works">How it works</Link><Link href="/#security">Security</Link><Link className="nav-cta" href="/preview">Fixture preview <span aria-hidden="true">↗</span></Link></nav></header>;
}
