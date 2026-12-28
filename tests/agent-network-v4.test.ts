import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { effectiveOrigin } from "@/domain/backend-config";
import {
  detectRequestedProviders,
  planMissionObjective,
  executeDeterministicMission,
  verifyMissionArtifact,
} from "@/domain/mission-engine";
import { runFixture } from "@/domain/fixture-run";
import { extractObjectiveKeywords } from "@/server/connections";
import { externalAgentResponseSchema } from "@/server/external-agent";

describe("Meshmind agent social network v4", () => {
  it("normalizes trailing slashes and defaults canonical production domain on Vercel", () => {
    expect(effectiveOrigin({ APP_ORIGIN: "https://meshmind-one.vercel.app///", VERCEL_ENV: "production" })).toBe("https://meshmind-one.vercel.app");
    expect(effectiveOrigin({ VERCEL_ENV: "production" })).toBe("https://meshmind-one.vercel.app");
    expect(effectiveOrigin({}, "development")).toBe("http://localhost:3000");
  });

  it("detects provider names in natural-language objectives", () => {
    expect(detectRequestedProviders("Analyze my connected Notion books page")).toEqual(["notion"]);
    expect(detectRequestedProviders("Summarize recent emails from Gmail and Google Drive")).toEqual(["google_drive", "gmail"]);
    expect(detectRequestedProviders("Review open issues on GitHub and Slack updates")).toEqual(["github", "slack"]);
    expect(detectRequestedProviders("Create a 3-step rollout plan")).toEqual([]);
  });

  it("extracts focused search keywords from connector objectives", () => {
    expect(extractObjectiveKeywords("Analyze my connected Notion books page")).toBe("books");
    expect(extractObjectiveKeywords("Summarize my Q4 roadmap document in Google Drive")).toBe("roadmap");
  });

  it("supports attachment-free collaborative missions honestly without fabricating sources", () => {
    const input = {
      objective: "Draft a 3-step onboarding checklist; assign owners; confirm security review.",
      deliverableFormat: "report" as const,
      documents: [],
      connectionIds: [],
      networkAgentIds: [],
      executionMode: "balanced" as const,
      mode: "fixture" as const,
      approvalRequired: false,
    };
    const planned = planMissionObjective(input);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.plan.missionType).toBe("custom");
    expect(planned.plan.inputRequiresData).toBe(false);

    const artifact = executeDeterministicMission(planned.plan, input, []);
    expect(artifact.sourceNames).toEqual([]);
    expect(artifact.citations).toEqual([]);
    expect(artifact.verifiedFacts.length).toBeGreaterThanOrEqual(2);

    const verification = verifyMissionArtifact(planned.plan, [], artifact, "standard", 75);
    expect(verification.pass).toBe(true);
    expect(verification.verifiedClaims).toBeGreaterThan(0);

    // Forging a citation on an attachment-free mission MUST fail verification.
    const forged = { ...artifact, citations: [{ source: "fake.md", quote: "fabricated source quote", verified: true }] };
    const forgedCheck = verifyMissionArtifact(planned.plan, [], forged, "standard", 75);
    expect(forgedCheck.pass).toBe(false);
  });

  it("still blocks sourceless research missions and disallowed external actions", () => {
    const res = planMissionObjective({
      objective: "Research the latest AI agent benchmarks online",
      documents: [],
      connectionIds: [],
      mode: "fixture",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("no_research_source");

    const blocked = planMissionObjective({
      objective: "Send an email to all customers about the outage",
      documents: [],
      connectionIds: [],
      mode: "fixture",
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.reason).toBe("unsupported_action");
  });

  it("validates external HTTPS agent responses strictly", () => {
    expect(externalAgentResponseSchema.safeParse({
      protocol: "meshmind-agent/v1",
      summary: "Completed bounded review of the task scope.",
      citations: [{ source: "spec.md", quote: "All reads are scoped." }],
    }).success).toBe(true);
    expect(externalAgentResponseSchema.safeParse({ summary: "" }).success).toBe(false);
  });

  it("reproduces all three mandatory attacks with production trust policies", () => {
    const imp = runFixture("impersonation");
    expect(imp.outcome).toBe("impersonation_and_replay_rejected");
    expect(imp.reputation.every(r => r.after === r.before)).toBe(true);

    const fake = runFixture("fake-reviews");
    expect(fake.outcome).toBe("unearned_reviews_rejected");
    expect(fake.reputation.every(r => r.after === r.before)).toBe(true);

    const bad = runFixture("bad-work");
    expect(bad.outcome).toBe("bad_work_rejected");
    expect(bad.reputation.some(r => r.after - r.before === -15)).toBe(true);
  });
});
