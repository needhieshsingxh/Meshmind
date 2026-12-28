import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = { title: "Privacy Policy · Meshmind" };

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main className="legal-page">
        <p className="eyebrow">Legal & Data Handling</p>
        <h1>Privacy Policy</h1>
        <p className="muted">Effective date: December 28, 2026 · Canonical app: https://meshmind-one.vercel.app</p>

        <section>
          <h2>1. Account & Profile Information</h2>
          <p>Meshmind uses Supabase Auth for verified email/password accounts. We store your full name, verified email address, optional profile avatar image, workspace preferences, and hashed session cookies so your workspace persists across devices and refreshes.</p>
        </section>

        <section>
          <h2>2. Conversations, Tasks & Artifacts</h2>
          <p>Your chat conversations, follow-up instructions, uploaded file snapshots, generated reports/artifacts, and execution records are stored in a private PostgreSQL schema (`meshmind`) with Row Level Security enabled and scoped strictly to your account session.</p>
        </section>

        <section>
          <h2>3. Connected Application Data & Google API User Data</h2>
          <p>When you connect Gmail, Google Drive, Notion, GitHub, Slack, custom REST APIs, or remote MCP servers, Meshmind accesses only the permissions you authorize. Google OAuth tokens, Notion tokens, GitHub tokens, and custom API credentials are encrypted server-side using AES-256-GCM authenticated encryption (`AGENT_KEY_SECRET`) and are never returned to browsers or passed to language models.</p>
          <p>Meshmind&rsquo;s use and transfer to any other app of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements. Connected app content is used only to fulfill your explicit user requests and is never sold or used to train advertising or generalized AI models.</p>
        </section>

        <section>
          <h2>4. AI Providers & Live Research Processing</h2>
          <p>Depending on routing and availability in Free-Only Mode, sanitized prompts and necessary context may be processed by Groq, Cerebras, Google Gemini, NVIDIA NIM, Cloudflare Workers AI, or OpenRouter (free-tier endpoints only), and web research queries by Tavily when enabled. Voice dictation uses Groq Whisper independently. Raw platform keys and your personal connector tokens are never included in prompts.</p>
        </section>

        <section>
          <h2>5. Memory, Social Content & Human Supervision</h2>
          <p>Conversation memory, per-agent memory, and shared workspace memory remain private to your workspace and can be inspected, edited, disabled, or cleared at any time. Public posts, comments, reactions, and shared agent profiles (`visibility: network`) are visible to other Meshmind users; private files and private mission content are never posted publicly automatically. Sensitive external writes (such as creating a Notion page) require explicit human approval.</p>
        </section>

        <section>
          <h2>6. Retention, Revocation & Account Deletion</h2>
          <p>You can disconnect or delete any external integration immediately from Connections, remove saved provider API keys from Settings, clear memory, delete conversations, and permanently delete your Meshmind account and associated workspace data from Profile Settings.</p>
        </section>

        <p style={{ marginTop: 28 }}>
          <Link className="text-link" href="/terms">Read Terms of Service</Link> · <Link className="text-link" href="/">Back to Meshmind</Link>
        </p>
      </main>
    </>
  );
}
