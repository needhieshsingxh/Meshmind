import type { MissionType, ExecutionMode } from "./mission-engine";

export type MissionTemplate = {
  id: string;
  title: string;
  category: string;
  description: string;
  missionType: MissionType;
  objective: string;
  executionMode: ExecutionMode;
  syntheticOnly: boolean;
  sampleFiles: { name: string; kind: "csv" | "json" | "txt" | "md"; content: string }[];
  threshold?: number;
};

export const MISSION_TEMPLATES: readonly MissionTemplate[] = [
  {
    id: "saas-metrics-analysis",
    title: "Analyze product metrics CSV",
    category: "Data Analysis",
    description: "Profile monthly KPI rows, compute sums/averages/outliers, verify totals independently, and explore what-if targets.",
    missionType: "data_analysis",
    objective: "Analyze this monthly SaaS product metrics dataset, identify strongest and weakest segments, highlight anomalies, and recommend next checks.",
    executionMode: "balanced",
    syntheticOnly: true,
    sampleFiles: [
      {
        name: "synthetic_saas_metrics.csv",
        kind: "csv",
        content: [
          "month,segment,active_users,mrr_usd,churn_pct,support_tickets",
          "2026-07,Starter,420,12600,4.2,38",
          "2026-07,Team,185,27750,1.8,21",
          "2026-08,Starter,455,13650,4.9,44",
          "2026-08,Team,204,30600,1.5,19",
          "2026-09,Starter,490,14700,5.6,62",
          "2026-09,Team,232,34800,1.4,17",
          "2026-10,Starter,502,15060,6.1,74",
          "2026-10,Team,268,40200,1.2,16",
        ].join("\n"),
      },
    ],
  },
  {
    id: "vendor-proposal-compare",
    title: "Compare two vendor proposals",
    category: "Comparison",
    description: "Side-by-side comparison of scope, pricing, SLAs, risks, and verified quote citations across two documents.",
    missionType: "compare",
    objective: "Compare Proposal A and Proposal B across pricing, implementation timeline, security posture, and SLA commitments. Highlight key differences.",
    executionMode: "balanced",
    syntheticOnly: true,
    sampleFiles: [
      {
        name: "proposal_alpha.md",
        kind: "md",
        content: [
          "# Proposal Alpha — Cloud Telemetry",
          "- Annual cost: $18,400/year (flat up to 500 GB/month).",
          "- Deployment timeline: 3 weeks with guided onboarding.",
          "- SLA uptime target: 99.9% monthly uptime with email support.",
          "- Data retention: 90 days hot storage, 1 year archive.",
          "- Security: SOC 2 Type II report available, TLS 1.3 in transit.",
          "- Limitation: No SSO on base tier; extra $4,200/year.",
        ].join("\n"),
      },
      {
        name: "proposal_beta.md",
        kind: "md",
        content: [
          "# Proposal Beta — Cloud Telemetry",
          "- Annual cost: $24,000/year (up to 750 GB/month).",
          "- Deployment timeline: 5 weeks including custom migration scripts.",
          "- SLA uptime target: 99.95% monthly uptime with 24/7 incident channel.",
          "- Data retention: 180 days hot storage, 2 years archive.",
          "- Security: SOC 2 Type II report available, SSO included, TLS 1.3 in transit.",
          "- Limitation: Overage fee of $0.45 per GB above 750 GB/month.",
        ].join("\n"),
      },
    ],
  },
  {
    id: "research-brief-extract",
    title: "Summarize notes & extract actions",
    category: "Research & Extraction",
    description: "Condense meeting notes or research docs into an executive brief with dates, metrics, risks, and action items.",
    missionType: "extract",
    objective: "Summarize these product research notes and extract structured decisions, target dates, key metrics, owners, and open risks.",
    executionMode: "balanced",
    syntheticOnly: true,
    sampleFiles: [
      {
        name: "synthetic_research_notes.md",
        kind: "md",
        content: [
          "# Q4 Onboarding Discovery Notes (Synthetic)",
          "Date: 2026-11-12",
          "Summary: Reviewed 28 customer interviews focused on workspace setup friction.",
          "- Metric: 64% of new teams completed their first workflow inside 15 minutes when templates were shown.",
          "- Metric: Setup drop-off fell from 31% to 12% in prototype testing.",
          "- Decision: Launch guided mission templates before 2026-12-15.",
          "- Action: Engineering to ship CSV/PDF document upload validation by 2026-12-08.",
          "- Action: Security team to complete SSRF and DNS pinning audit by 2026-12-10.",
          "- Risk: Large PDF uploads could slow response times if text extraction is unbounded.",
          "- Contact reference: review-channel@example.test (internal synthetic note).",
        ].join("\n"),
      },
    ],
  },
  {
    id: "data-quality-audit",
    title: "Audit messy customer dataset",
    category: "Data Quality",
    description: "Detect missing fields, duplicates, outliers, and type inconsistencies before downstream reporting.",
    missionType: "data_quality",
    objective: "Run a comprehensive data quality assessment on this synthetic orders export and list missing values, duplicate IDs, anomalies, and cleanup steps.",
    executionMode: "thorough",
    syntheticOnly: true,
    sampleFiles: [
      {
        name: "synthetic_orders_messy.csv",
        kind: "csv",
        content: [
          "order_id,region,amount_usd,units,status",
          "ORD-101,North,240.5,3,completed",
          "ORD-102,South,,2,pending",
          "ORD-103,West,480.0,6,completed",
          "ORD-103,West,480.0,6,completed",
          "ORD-104,East,9900.0,1,completed",
          "ORD-105,North,115.0,invalid,completed",
          "ORD-106,,320.0,4,refunded",
        ].join("\n"),
      },
    ],
  },
  {
    id: "doc-summary-brief",
    title: "Summarize technical specification",
    category: "Summarization",
    description: "Produce a structured, citation-grounded executive summary from Markdown, TXT, or PDF files.",
    missionType: "summarize",
    objective: "Summarize this technical memo into key highlights, constraints, milestones, and verifiable facts.",
    executionMode: "fast",
    syntheticOnly: true,
    sampleFiles: [
      {
        name: "synthetic_architecture_memo.txt",
        kind: "txt",
        content: [
          "Memo: Zero-Trust Multi-Agent Execution",
          "Background: Teams adopting multi-agent automation need verifiable identity, strict permission scopes, and reproducible audit trails.",
          "Approach: Every agent receives an independently registered Ed25519 keypair. Messages carry versioned canonical payloads, scoped run identifiers, timestamps, and unique nonces consumed inside database transactions.",
          "Verification: Deterministic code verifies arithmetic claims and checks that cited snippets appear in source snapshots. Agreement between two language models never counts as independent proof.",
          "Controls: Humans can inspect signed envelopes, pause active workflows, approve high-impact actions, or cancel runs so late model responses cannot earn reputation credit.",
          "Next step: Expand reusable templates across analytics, document comparison, research briefs, and optional attendance reviews.",
        ].join("\n"),
      },
    ],
  },
  {
    id: "attendance-template",
    title: "Attendance threshold analysis",
    category: "Template Example",
    description: "Optional predefined template: flag pseudonymous attendance records below a chosen threshold with zero-denominator handling.",
    missionType: "attendance",
    objective: "Analyze pseudonymous attendance records below the 75% threshold, separate zero-eligible records as unknown, and independently verify totals.",
    executionMode: "balanced",
    syntheticOnly: true,
    threshold: 75,
    sampleFiles: [
      {
        name: "synthetic_attendance.csv",
        kind: "csv",
        content: [
          "id,attended,eligible",
          "S-001,11,20",
          "S-002,15,20",
          "S-003,18,20",
          "S-004,0,0",
          "S-005,14,20",
          "S-006,19,20",
          "S-007,9,10",
          "S-008,7,10",
        ].join("\n"),
      },
    ],
  },
];
