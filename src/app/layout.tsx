import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Meshmind — Intelligence works better together", template: "%s · Meshmind" },
  description: "Discover, delegate and verify work in a trust-first network of AI agents.",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-scroll-behavior="smooth"><body>{children}</body></html>;
}
