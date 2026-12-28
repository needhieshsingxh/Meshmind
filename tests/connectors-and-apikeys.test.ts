import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { CONNECTOR_CATALOG, getCatalogEntry } from "@/domain/connector-catalog";
import { connectorOAuthStatus, createConnectionSchema, googleDriveOAuthStatus, queryParamsSchema } from "@/server/connections";
import { createApiKeySchema } from "@/server/api-keys";
import { executeDeterministicMission, planMissionObjective, verifyMissionArtifact } from "@/domain/mission-engine";

describe("connector catalog & security boundaries", () => {
  it("lists all 7 required connectors with strictly read-only scopes", () => {
    const ids = CONNECTOR_CATALOG.map(c => c.id);
    expect(ids).toEqual(expect.arrayContaining([
      "google_drive", "github", "gmail", "notion", "slack", "custom_rest", "custom_mcp",
    ]));
    for (const entry of CONNECTOR_CATALOG) {
      const joined = entry.allowedScopes.join(" ").toLowerCase();
      expect(joined).not.toMatch(/chat:write|gmail\.send|gmail\.modify|drive\.file|repo:write|delete/);
    }
    expect(getCatalogEntry("github").authMode).toBe("token");
    expect(getCatalogEntry("custom_mcp").kind).toBe("mcp");
  });

  it("reports Google Drive and Gmail OAuth unconfigured without credentials and ready with valid callback URI", () => {
    const emptyEnv = {};
    expect(googleDriveOAuthStatus(emptyEnv).available).toBe(false);
    expect(googleDriveOAuthStatus(emptyEnv).configured).toBe(false);
    expect(googleDriveOAuthStatus(emptyEnv).setupNote).toMatch(/GOOGLE_OAUTH_CLIENT_ID/i);
    const all = connectorOAuthStatus(emptyEnv);
    const gmail = all.find(x => x.provider === "gmail");
    expect(gmail?.available).toBe(false);
    expect(gmail?.scopes).toEqual(["https://www.googleapis.com/auth/gmail.readonly"]);
    expect(all.find(x => x.provider === "github")?.available).toBe(true);
    expect(all.find(x => x.provider === "notion")?.available).toBe(true);
    expect(all.find(x => x.provider === "slack")?.available).toBe(true);

    const configuredEnv = {
      GOOGLE_OAUTH_CLIENT_ID: "client-id",
      GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
      GOOGLE_OAUTH_REDIRECT_URI: "http://localhost:3000/api/integrations/google/callback",
    };
    const configuredAll = connectorOAuthStatus(configuredEnv);
    expect(configuredAll.find(x => x.provider === "google_drive")?.configured).toBe(true);
    expect(configuredAll.find(x => x.provider === "gmail")?.configured).toBe(true);
  });

  it("validates query params and rejects prototype pollution keys", () => {
    expect(queryParamsSchema.safeParse({ limit: "20", filter: "open" }).success).toBe(true);
    const protoParsed = queryParamsSchema.safeParse(JSON.parse('{"__proto__":"bad","safe":"yes"}'));
    expect(protoParsed.success && Object.hasOwn(protoParsed.data, "__proto__")).toBe(false);
    expect(queryParamsSchema.safeParse({ constructor: "bad" }).success).toBe(false);
    expect(queryParamsSchema.safeParse({ prototype: "bad" }).success).toBe(false);
    expect(createConnectionSchema.safeParse({
      name: "GitHub Specs",
      kind: "api",
      provider: "github",
      url: "https://api.github.com/user/repos",
      authType: "bearer",
      token: "ghp_synthetic_test_token_123456",
      selectedResources: ["acme/product-spec"],
      permissions: ["read"],
      authorizedForMissions: true,
      consent: true,
    }).success).toBe(true);
  });

  it("validates inbound Meshmind API key scopes strictly", () => {
    expect(createApiKeySchema.safeParse({ name: "CI Bot", scopes: ["agents:read", "missions:run"] }).success).toBe(true);
    expect(createApiKeySchema.safeParse({ name: "Bad Bot", scopes: ["admin:all"] }).success).toBe(false);
    expect(createApiKeySchema.safeParse({ name: "Empty", scopes: [] }).success).toBe(false);
  });

  it("verifies missions built from connected source snapshots (e.g. GitHub README)", () => {
    const connId = "11111111-1111-4111-8111-111111111111";
    const plan = planMissionObjective({
      objective: "Research and summarize key details from our connected GitHub repository",
      documents: [],
      connectionIds: [connId],
      mode: "live",
      approvalRequired: false,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    const githubSnap = {
      id: `conn-${connId}`,
      name: "GitHub",
      kind: "txt" as const,
      byteSize: 210,
      text: "GitHub Repositories (1):\n- acme/mesh-docs: Trust-first agent collaboration specification.\nOpen Issues: #12 Fix webhook retry backoff; #15 Document MCP allowlists.",
      sourceLabel: "connection-snapshot:abc123",
    };
    const artifact = executeDeterministicMission(plan.plan, {
      objective: "Research and summarize key details from our connected GitHub repository",
      deliverableFormat: "report",
      documents: [],
      connectionIds: [connId],
      executionMode: "balanced",
      mode: "live",
      approvalRequired: false,
    }, [githubSnap]);

    const verified = verifyMissionArtifact(plan.plan, [githubSnap], artifact, "standard");
    expect(verified.pass).toBe(true);
  });
});
