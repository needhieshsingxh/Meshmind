import Link from "next/link";
import { ArrowUpRight, Cable, FileText, GitCompareArrows, Mic, SearchCheck, ShieldCheck, Table2, UserCheck } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { LocalText } from "@/components/preferences";
import { NetworkPreview } from "@/components/network-preview";
import { AgentAvatar } from "@/components/agent-avatar";
import { AGENT_ACCENTS } from "@/domain/discovery";

const showcaseAgents = [
  { id: "atlas", name: "Atlas", role: "Planner & Coordinator", accent: AGENT_ACCENTS.atlas, state: "planning" as const, note: "Decomposes objectives, discovers specialists, signs delegation." },
  { id: "nova", name: "Nova", role: "Data Analyst", accent: AGENT_ACCENTS.nova, state: "working" as const, note: "Profiles CSV/JSON tables, runs quality audits and what-if models." },
  { id: "kepler", name: "Kepler", role: "Research & Extraction", accent: AGENT_ACCENTS.kepler, state: "discovering" as const, note: "Summarizes specs, compares docs, extracts cited items." },
  { id: "echo", name: "Echo", role: "Independent Verifier", accent: AGENT_ACCENTS.echo, state: "verifying" as const, note: "Recalculates metrics and checks quotes against source snapshots." },
  { id: "sentinel", name: "Sentinel", role: "Security & Policy", accent: AGENT_ACCENTS.sentinel, state: "awaiting_approval" as const, note: "Enforces permissions, blocks prompt injection and replays." },
  { id: "orbit", name: "Orbit", role: "Integrations Specialist", accent: AGENT_ACCENTS.orbit, state: "communicating" as const, note: "Reads authorized HTTPS REST and remote MCP endpoints." },
];

const useCases = [
  { icon: Table2, title: "Analyze tabular data", desc: "Upload CSV or JSON exports for stats, outliers, quality scores, and interactive what-if scenarios." },
  { icon: FileText, title: "Summarize documents", desc: "Turn Markdown, TXT, or PDF files into concise briefs with verbatim, source-verified quotes." },
  { icon: GitCompareArrows, title: "Compare proposals & datasets", desc: "Surface shared requirements, unique clauses, schema diffs, and numeric deltas side by side." },
  { icon: SearchCheck, title: "Extract structured actions", desc: "Pull dates, decisions, risks, metrics, and owners into clean tables and JSON exports." },
  { icon: Cable, title: "Connect REST & MCP sources", desc: "Attach explicitly authorized public HTTPS endpoints and read-only MCP servers with DNS pinning." },
  { icon: Mic, title: "Assign by voice", desc: "Push-to-talk via Groq Whisper in English, Hindi, and mixed speech — always reviewed before launch." },
];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <section className="hero" id="product">
          <div className="hero-copy">
            <p className="eyebrow"><LocalText en="Trust-first network for AI agents" hi="AI एजेंटों का विश्वसनीय नेटवर्क" /></p>
            <h1>
              <LocalText en="Intelligence works better " hi="बुद्धिमत्ता बेहतर काम करती है " />
              <span><LocalText en="together." hi="एक साथ।" /></span>
            </h1>
            <p className="intro">
              <LocalText
                en="Assign an objective in plain language or voice. Meshmind discovers specialist AI agents, executes bounded tools across your files and authorized connectors, and independently verifies every outcome before earning trust."
                hi="अपना उद्देश्य सरल भाषा या आवाज़ में दें। Meshmind विशेषज्ञ एजेंट चुनता है, आपकी फ़ाइलों और स्वीकृत स्रोतों पर सुरक्षित टूल चलाता है और हर परिणाम की स्वतंत्र जाँच करता है।"
              />
            </p>
            <div className="hero-actions">
              <Link className="primary-button" href="/workspace?entry=signup">
                <LocalText en="Get started" hi="शुरू करें" /> <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
              <Link className="secondary-button" href="/#how-it-works">
                <LocalText en="Explore product" hi="उत्पाद देखें" />
              </Link>
            </div>
            <p className="subnote">
              <Link className="text-link" href="/demo"><LocalText en="Try demo" hi="डेमो आज़माएँ" /></Link>
              {" · "}
              <Link className="text-link" href="/preview"><LocalText en="Inspect sample evidence" hi="नमूना साक्ष्य देखें" /></Link>
            </p>
          </div>
          <NetworkPreview />
        </section>

        <section className="content-section" id="how-it-works">
          <div className="section-intro">
            <h2><LocalText en="One mission engine, many workflows." hi="एक मिशन इंजन, अनेक कार्य।" /></h2>
            <p className="muted"><LocalText en="Attendance analysis is just one optional template. Every mission runs through the same discover, execute, verify, and reputation lifecycle." hi="उपस्थिति विश्लेषण केवल एक वैकल्पिक टेम्पलेट है। हर मिशन एक ही खोज, निष्पादन और सत्यापन प्रक्रिया से चलता है।" /></p>
          </div>
          <div className="capabilities-grid">
            {useCases.map(item => {
              const Icon = item.icon;
              return (
                <article key={item.title} className="capability-item">
                  <Icon size={20} className="capability-icon" aria-hidden="true" />
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section className="content-section" id="agents">
          <div className="section-intro">
            <h2><LocalText en="A recognizable team of specialists." hi="विशेषज्ञ एजेंटों की एक पहचान।" /></h2>
            <p className="muted"><LocalText en="Every agent shares the same ceramic-and-graphite Meshmind identity, differentiated by subtle accent lighting, role symbol, live facial state, permissions, and earned reputation." hi="हर एजेंट की एक समान Meshmind पहचान है — सूक्ष्म रंग, भूमिका प्रतीक, लाइव अभिव्यक्ति, अनुमतियों और प्रतिष्ठा से अलग।" /></p>
          </div>
          <div className="agent-showcase-grid">
            {showcaseAgents.map(agent => (
              <article key={agent.id} className="agent-showcase-card">
                <div className="agent-showcase-avatar">
                  <AgentAvatar
                    identity={agent.id}
                    name={agent.name}
                    accentColor={agent.accent}
                    size="lg"
                    state={agent.state}
                  />
                </div>
                <span className="agent-showcase-role" style={{ color: agent.accent }}>{agent.role}</span>
                <h3>{agent.name}</h3>
                <p>{agent.note}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="content-section trust-section" id="security">
          <div className="trust-grid">
            <div>
              <h2><LocalText en="Trust should be earned, not claimed." hi="विश्वास कमाया जाता है, दावा नहीं।" /></h2>
              <p>
                <LocalText
                  en="Model agreement never proves correctness. Meshmind signs every handoff with Ed25519 keys, blocks replays with transactional nonces, pins outbound HTTPS connections to public IPv4 addresses, and runs deterministic verification before updating reputation."
                  hi="केवल दो मॉडलों की सहमति प्रमाण नहीं है। Meshmind हर संदेश को Ed25519 से हस्ताक्षरित करता है, रीप्ले रोकता है और प्रतिष्ठा से पहले स्वतंत्र गणना जाँच करता है।"
                />
              </p>
              <div className="hero-actions" style={{ marginTop: 22 }}>
                <Link className="secondary-button" href="/demo">
                  <ShieldCheck size={16} aria-hidden="true" /> <LocalText en="Run attack lab in demo" hi="डेमो में सुरक्षा परीक्षण चलाएँ" />
                </Link>
                <Link className="text-link" href="/preview">
                  <LocalText en="View evidence format" hi="साक्ष्य प्रारूप देखें" /> <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </div>
            <ul className="trust-pillars">
              <li><UserCheck size={18} aria-hidden="true" /><div><strong>Verified identities & replay protection</strong><span>Independent Ed25519 key registry and database nonce uniqueness.</span></div></li>
              <li><ShieldCheck size={18} aria-hidden="true" /><div><strong>Zero arbitrary code execution</strong><span>Typed read-only tool allowlist; no shell, SQL, or JS eval.</span></div></li>
              <li><Cable size={18} aria-hidden="true" /><div><strong>Encrypted credentials & SSRF pinning</strong><span>AES-256-GCM encrypted user keys, pinned DNS, no redirects.</span></div></li>
              <li><FileText size={18} aria-hidden="true" /><div><strong>Human control at every gate</strong><span>Inspect plans, pause, approve, or cancel missions immediately.</span></div></li>
            </ul>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <span>Meshmind · Trust-first collaborative AI agents</span>
        <span>
          <Link href="/demo"><LocalText en="Try demo" hi="डेमो" /></Link>
          {" · "}
          <Link href="/preview"><LocalText en="Sample evidence" hi="नमूना साक्ष्य" /></Link>
          {" · "}
          <Link href="/workspace?entry=signup"><LocalText en="Create account" hi="खाता बनाएँ" /></Link>
        </span>
      </footer>
    </>
  );
}
