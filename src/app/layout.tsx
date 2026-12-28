import type { Metadata } from "next";
import "./globals.css";
import { PreferencesProvider } from "@/components/preferences";

export const metadata: Metadata = {
  title: { default: "Meshmind — Intelligence works better together", template: "%s · Meshmind" },
  description: "Discover, delegate and verify work in a trust-first network of AI agents.",
  verification: { google: "xmgw4NG741aYcGeCcIl-oGIlRCpVkCWPRs314gS2pnc" },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-scroll-behavior="smooth"><body><PreferencesProvider>{children}</PreferencesProvider></body></html>;
}
