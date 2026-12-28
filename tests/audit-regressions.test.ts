import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { parseTextDocument } from "../src/domain/document-parser";
import {
  planMissionObjective,
  executeDeterministicMission,
  verifyMissionArtifact,
  type GeneralMissionInput,
  type MissionArtifact,
} from "../src/domain/mission-engine";
import { validateRemoteToolArgs, callMcpReadTool } from "../src/server/mcp-client";
import { googleDriveOAuthStatus } from "../src/server/connections";

describe("audit 09ad300 critical regressions", () => {
  it("1. fails verification whenever mandatory mission-specific result fields are omitted", () => {
    const csvDoc = parseTextDocument("t1", "metrics.csv", "csv", "month,rev,users\n2026-01,100,10\n2026-02,200,20");
    const attDoc = parseTextDocument("a1", "att.csv", "csv", "id,attended,eligible\nS-001,5,10\nS-002,9,10");
    const md1 = parseTextDocument("m1", "a.md", "md", "# Plan A\nCost is $100 with email support and 99.9% uptime.");
    const md2 = parseTextDocument("m2", "b.md", "md", "# Plan B\nCost is $200 with 24/7 support and 99.95% uptime.");

    const cases: { input: GeneralMissionInput; docs: ReturnType<typeof parseTextDocument>[]; omit: (a: MissionArtifact) => MissionArtifact; checkField: string }[] = [
      {
        input: { objective: "Analyze attendance below 75%", missionType: "attendance", deliverableFormat: "report", documents: [attDoc], connectionIds: [], executionMode: "balanced", mode: "fixture", threshold: 75, approvalRequired: false },
        docs: [attDoc],
        omit: a => ({ ...a, attendance: undefined }),
        checkField: "attendance_required_fields",
      },
      {
        input: { objective: "Analyze revenue CSV", missionType: "data_analysis", deliverableFormat: "table", documents: [csvDoc], connectionIds: [], executionMode: "balanced", mode: "fixture", approvalRequired: false },
        docs: [csvDoc],
        omit: a => ({ ...a, columnStats: undefined }),
        checkField: "numeric_recalculation",
      },
      {
        input: { objective: "Audit data quality", missionType: "data_quality", deliverableFormat: "quality_audit", documents: [csvDoc], connectionIds: [], executionMode: "balanced", mode: "fixture", approvalRequired: false },
        docs: [csvDoc],
        omit: a => ({ ...a, qualityScore: undefined }),
        checkField: "quality_score_recalc",
      },
      {
        input: { objective: "Model what-if revenue increase", missionType: "what_if", deliverableFormat: "report", documents: [csvDoc], connectionIds: [], executionMode: "balanced", mode: "fixture", whatIfFactor: 0.2, approvalRequired: false },
        docs: [csvDoc],
        omit: a => ({ ...a, whatIf: undefined }),
        checkField: "what_if_required_fields",
      },
      {
        input: { objective: "Compare Plan A vs Plan B", missionType: "compare", deliverableFormat: "comparison", documents: [md1, md2], connectionIds: [], executionMode: "balanced", mode: "fixture", approvalRequired: false },
        docs: [md1, md2],
        omit: a => ({ ...a, comparison: undefined }),
        checkField: "comparison_required_fields",
      },
      {
        input: { objective: "Extract structured dates and costs", missionType: "extract", deliverableFormat: "json_extract", documents: [md1], connectionIds: [], executionMode: "balanced", mode: "fixture", approvalRequired: false },
        docs: [md1],
        omit: a => ({ ...a, extracted: undefined }),
        checkField: "extract_required_fields",
      },
      {
        input: { objective: "Summarize this plan", missionType: "summarize", deliverableFormat: "summary", documents: [md1], connectionIds: [], executionMode: "balanced", mode: "fixture", approvalRequired: false },
        docs: [md1],
        omit: a => ({ ...a, citations: [] }),
        checkField: "summary_citations_present",
      },
    ];

    for (const c of cases) {
      const planned = planMissionObjective(c.input);
      expect(planned.ok).toBe(true);
      if (!planned.ok) continue;
      const valid = executeDeterministicMission(planned.plan, c.input, c.docs);
      expect(verifyMissionArtifact(planned.plan, c.docs, valid).pass).toBe(true);

      const stripped = c.omit(valid);
      const checked = verifyMissionArtifact(planned.plan, c.docs, stripped);
      expect(checked.pass).toBe(false);
      expect(checked.checks.some(ch => ch.field === c.checkField && !ch.pass)).toBe(true);
    }
  });

  it("2. separates unverified LLM prose from verified deterministic facts and rejects prose-only credit", () => {
    const doc = parseTextDocument("s1", "memo.txt", "txt", "Quarterly reliability stayed at 99.95% across all production API clusters with zero critical incidents.");
    const input: GeneralMissionInput = {
      objective: "Summarize reliability memo",
      missionType: "summarize",
      deliverableFormat: "summary",
      documents: [doc],
      connectionIds: [],
      executionMode: "balanced",
      mode: "live",
      approvalRequired: false,
    };
    const planned = planMissionObjective(input);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    // Unsupported prose-only artifact with zero deterministic claims MUST fail verification!
    const proseOnly: MissionArtifact = {
      missionType: "summarize",
      title: "Document summarization",
      summary: "Everything looks completely great according to the model.",
      executionMode: "groq_tools",
      model: "openai/gpt-oss-20b",
      verificationBasis: "deterministic_facts_only",
      verifiedFacts: [],
      llmSynthesis: {
        summary: "Everything looks completely great according to the model.",
        highlights: ["Revenue supposedly doubled."],
        model: "openai/gpt-oss-20b",
        status: "unverified_prose",
        note: "Excluded from credit.",
      },
      highlights: [],
      metrics: [],
      tables: [],
      citations: [],
      toolTrace: [],
      unverifiedNotes: [],
      securityNotes: [],
      sourceNames: ["memo.txt"],
      createdAt: new Date().toISOString(),
    };
    const result = verifyMissionArtifact(planned.plan, [doc], proseOnly);
    expect(result.pass).toBe(false);
    expect(result.proseStatus).toBe("unverified_prose_excluded");
    expect(result.unverifiedProseCount).toBe(2);
    expect(result.verifiedClaims).toBe(0);
  });

  it("3. verifies FULL verbatim quotes against the SPECIFIC attributed source (no 80-char truncation or cross-doc leak)", () => {
    const longQuote = "Meshmind validates complete quotations against their exact attributed source document rather than truncating after eighty characters or searching across unrelated files.";
    const docA = parseTextDocument("a", "doc-a.txt", "txt", longQuote);
    const docB = parseTextDocument("b", "doc-b.txt", "txt", "Totally different second document containing zero overlapping sentences.");
    const input: GeneralMissionInput = {
      objective: "Summarize both documents",
      missionType: "summarize",
      deliverableFormat: "summary",
      documents: [docA, docB],
      connectionIds: [],
      executionMode: "balanced",
      mode: "fixture",
      approvalRequired: false,
    };
    const planned = planMissionObjective(input);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const base = executeDeterministicMission(planned.plan, input, [docA, docB]);
    expect(verifyMissionArtifact(planned.plan, [docA, docB], base).pass).toBe(true);

    // Tamper ONLY the tail past character 80 -> MUST FAIL!
    const tailTampered: MissionArtifact = {
      ...base,
      citations: [{ source: "doc-a.txt", quote: longQuote.replace("unrelated files.", "FABRICATED CLAIM."), verified: true }],
    };
    expect(verifyMissionArtifact(planned.plan, [docA, docB], tailTampered).pass).toBe(false);

    // Attribute doc-a's exact quote to doc-b -> MUST FAIL!
    const wrongSource: MissionArtifact = {
      ...base,
      citations: [{ source: "doc-b.txt", quote: longQuote, verified: true }],
    };
    expect(verifyMissionArtifact(planned.plan, [docA, docB], wrongSource).pass).toBe(false);
  });

  it("4. enforces explicit per-tool MCP allowlist and AJV JSON Schema argument validation", async () => {
    // Missing explicit allowlist MUST reject even for a read-only sounding tool name!
    await expect(
      callMcpReadTool("https://mcp.example.com/mcp", "get_docs", {}, undefined, {
        authorizedTools: [],
        resolver: async () => ["8.8.8.8"],
      }),
    ).rejects.toThrow("tool_not_explicitly_authorized");

    // AJV JSON Schema argument checks
    const schema = {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2 },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
      required: ["query"],
    };
    expect(validateRemoteToolArgs(schema, { query: "sla", limit: 5 }).ok).toBe(true);
    expect(validateRemoteToolArgs(schema, { limit: 5 }).ok).toBe(false); // missing required query
    expect(validateRemoteToolArgs(schema, { query: "sla", limit: 999 }).ok).toBe(false); // exceeds max
    expect(validateRemoteToolArgs(schema, { query: "sla", unexpected: true }).ok).toBe(false); // extra property blocked fail-closed
    expect(validateRemoteToolArgs(null, {}).ok).toBe(false);
  });

  it("7. prevents deterministic mode from silently skipping selected external sources", () => {
    const res = planMissionObjective({
      objective: "Research connected docs",
      missionType: "research",
      documents: [],
      connectionIds: ["11111111-1111-4111-8111-111111111111"],
      mode: "fixture",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("connections_require_live_mode");
      expect(res.clarification).toMatch(/Live Groq/i);
    }
  });

  it("8. distinguishes unconfigured, invalid-redirect, and configured/ready Google Drive OAuth", () => {
    const missing = googleDriveOAuthStatus({});
    expect(missing.available).toBe(false);
    expect(missing.configured).toBe(false);
    expect(missing.credentialsPresent).toBe(false);

    const badRedirect = googleDriveOAuthStatus({
      GOOGLE_OAUTH_CLIENT_ID: "id-123",
      GOOGLE_OAUTH_CLIENT_SECRET: "secret-456",
      GOOGLE_OAUTH_REDIRECT_URI: "https://example.com/wrong-path",
    });
    expect(badRedirect.configured).toBe(false);
    expect(badRedirect.available).toBe(false);
    expect(badRedirect.redirectValid).toBe(false);

    const ready = googleDriveOAuthStatus({
      GOOGLE_OAUTH_CLIENT_ID: "id-123",
      GOOGLE_OAUTH_CLIENT_SECRET: "secret-456",
      GOOGLE_OAUTH_REDIRECT_URI: "https://example.com/api/integrations/google/callback",
    });
    expect(ready.available).toBe(true);
    expect(ready.configured).toBe(true);
    expect(ready.credentialsPresent).toBe(true);
    expect(ready.setupNote).toMatch(/not connected until/i);
  });

  it("9. rejects sourceless research objectives honestly without claiming live web search", () => {
    const res = planMissionObjective({
      objective: "Research the latest industry news about AI agents",
      missionType: "research",
      documents: [],
      connectionIds: [],
      mode: "live",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("no_research_source");
      expect(res.clarification).toMatch(/web search is not available/i);
    }
  });
});
