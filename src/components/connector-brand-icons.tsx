import { Cable, Database } from "lucide-react";
import type { ConnectorProviderId } from "@/domain/connector-catalog";

export function ConnectorBrandIcon({ provider, size = 18 }: { provider: ConnectorProviderId; size?: number }) {
  switch (provider) {
    case "google_drive":
      return (
        <svg width={size} height={size} viewBox="0 0 87.3 78" aria-hidden="true">
          <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da" />
          <path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47" />
          <path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.5l5.85 11.5z" fill="#ea4335" />
          <path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d" />
          <path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc" />
          <path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00" />
        </svg>
      );
    case "gmail":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 6.5V18a2 2 0 0 0 2 2h2V10.5L12 15l6-4.5V20h2a2 2 0 0 0 2-2V6.5a2 2 0 0 0-3.2-1.6L12 10 5.2 4.9A2 2 0 0 0 2 6.5Z" fill="#ea4335" />
          <path d="M2 6.5V18a2 2 0 0 0 2 2h2V10.5L2 7.5Z" fill="#4285f4" />
          <path d="M22 6.5V18a2 2 0 0 1-2 2h-2V10.5l4-3Z" fill="#34a853" />
          <path d="M18 10.5V5.6l.8-.7A2 2 0 0 1 22 6.5v1Z" fill="#fbbc04" />
        </svg>
      );
    case "github":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 .5A12 12 0 0 0 8.2 23.9c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.8-1.3-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .5Z" />
        </svg>
      );
    case "notion":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4.2 3.9 15.6 3c1.4-.1 1.8 0 2.7.6l3.2 2.3c.5.4.6.5.6.9v13.1c0 .9-.3 1.5-1.4 1.6l-13.9.8c-.8 0-1.2-.1-1.6-.6L2.4 18c-.4-.5-.6-.9-.6-1.5V5.5c0-.9.4-1.5 1.4-1.6Z" fill="var(--text)" opacity=".14" />
          <path d="M4.6 4.4 15.3 3.6c1.2-.1 1.6.1 2.3.6l2.7 2c.3.2.4.5.4.9v12.1c0 .8-.3 1.2-1.2 1.3l-12.5.7c-.6 0-1-.1-1.3-.5L3.3 17.6c-.3-.4-.4-.7-.4-1.2V5.8c0-.8.4-1.3 1.7-1.4Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8.5 9.2v8.2M15.4 8.7v8.2M8.5 9.2l6.9 7.7M7.2 9.2h2.4M14.1 8.7h2.4M7.2 17.4h2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "slack":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 15a2 2 0 1 1-2-2h2v2Zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5Z" fill="#e01e5a" />
          <path d="M9 6a2 2 0 1 1 2-2v2H9Zm0 1a2 2 0 1 1 0 4H4a2 2 0 1 1 0-4h5Z" fill="#36c5f0" />
          <path d="M18 9a2 2 0 1 1 2 2h-2V9Zm-1 0a2 2 0 1 1-4 0V4a2 2 0 1 1 4 0v5Z" fill="#2eb67d" />
          <path d="M15 18a2 2 0 1 1-2 2v-2h2Zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5Z" fill="#ecb22e" />
        </svg>
      );
    case "custom_mcp":
      return <Cable size={size} aria-hidden="true" />;
    default:
      return <Database size={size} aria-hidden="true" />;
  }
}
