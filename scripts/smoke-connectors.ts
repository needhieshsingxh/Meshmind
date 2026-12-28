import assert from "node:assert/strict";

const origin = process.env.APP_ORIGIN ?? "";
if (origin !== "http://127.0.0.1:3102") throw new Error("Run only with isolated local smoke harness.");

async function call(path: string, method = "GET", body?: object, headers: Record<string, string> = {}, expected?: number) {
  const res = await fetch(origin + path, {
    method,
    headers: { Origin: origin, ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  if (expected !== undefined) assert.equal(res.status, expected, `${method} ${path} -> ${res.status}: ${JSON.stringify(data)}`);
  return { status: res.status, data, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function runLiveMissionToCompletion(cookie: string, connectionIds: string[], objective: string) {
  const created = await call("/api/missions", "POST", {
    objective,
    documents: [],
    connectionIds,
    executionMode: "balanced",
    mode: "live",
    approvalRequired: false,
    externalConsent: true,
  }, { Cookie: cookie }, 201);
  let run = created.data.run;
  for (let i = 0; i < 8 && !["COMPLETED", "REJECTED", "FAILED", "CANCELLED"].includes(run.state); i++) {
    if (run.approvalRequired && run.approvalState === "pending") {
      const approved = await call(`/api/runs/${run.id}/approve`, "POST", { decision: "approve" }, { Cookie: cookie }, 200);
      run = approved.data.run;
      continue;
    }
    const stepped = await call(`/api/runs/${run.id}/step`, "POST", { version: run.version }, { Cookie: cookie }, 200);
    run = stepped.data.run;
  }
  assert.equal(run.state, "COMPLETED", `expected COMPLETED for "${objective}", got ${run.state}: ${JSON.stringify(run.events?.slice(-2))}`);
  assert.ok(run.missionPlan?.sourceSnapshots?.length >= 1, "expected immutable sourceSnapshots");
  assert.equal(run.reputation.length, 3, "expected 3-agent reputation credit");
  return run;
}

async function main() {
  const pass = "Strong-product-password-123";
  const login = await call("/api/session/product", "POST", { action: "login", email: "connector-tester@example.com", password: pass }, {}, 200);
  const cookie = login.cookie;
  assert.ok(cookie);

  // 1. Account management: verified email, password change, email change, recovery, resend
  const prof = await call("/api/profile", "GET", undefined, { Cookie: cookie }, 200);
  assert.equal(prof.data.profile.email, "connector-tester@example.com");
  assert.ok(prof.data.profile.emailVerifiedAt);
  await call("/api/profile/security", "POST", { action: "password", currentPassword: pass, newPassword: "New-strong-password-456" }, { Cookie: cookie }, 200);
  await call("/api/profile/security", "POST", { action: "email", currentPassword: pass, newEmail: "new-operator@example.com" }, { Cookie: cookie }, 200);
  await call("/api/profile/security", "POST", { action: "recover_complete", accessToken: "synthetic-recovery-token-1234567890", newPassword: pass }, {}, 200);
  await call("/api/session/product", "POST", { action: "recover", email: "operator@example.com" }, {}, 202);
  await call("/api/session/product", "POST", { action: "resend", email: "operator@example.com" }, {}, 202);
  console.log("PASS: verified email sync, change password, change email, forgot/recover/resend password flows.");

  // 2. Connector Catalog lists all 7 connectors
  const catalogRes = await call("/api/connections", "GET", undefined, { Cookie: cookie }, 200);
  const ids = (catalogRes.data.catalog as { id: string }[]).map(c => c.id);
  for (const req of ["google_drive", "github", "gmail", "notion", "slack", "custom_rest", "custom_mcp"]) {
    assert.ok(ids.includes(req), `catalog missing ${req}`);
  }
  const driveOAuth = (catalogRes.data.oauth as { provider: string; available: boolean }[]).find(o => o.provider === "google_drive");
  const gmailOAuth = (catalogRes.data.oauth as { provider: string; available: boolean }[]).find(o => o.provider === "gmail");
  assert.equal(driveOAuth?.available, false);
  assert.equal(gmailOAuth?.available, false);
  console.log("PASS: connector catalog exposes all 7 connectors with honest OAuth status.");

  // 3. Save encrypted Groq key so live tool-calling connector missions execute genuinely
  await call("/api/settings/provider", "POST", { apiKey: "gsk_smoke_test_key_1234567890", model: "openai/gpt-oss-20b" }, { Cookie: cookie }, 201);

  // 4. GitHub connector: connect -> test -> select repo -> USE INSIDE REAL 3-AGENT MISSION
  const gh = await call("/api/connections", "POST", {
    name: "GitHub Specs",
    kind: "api",
    provider: "github",
    url: "https://api.github.com/user/repos",
    authType: "bearer",
    token: "ghp_synthetic_token_123456",
    selectedResources: ["acme/mesh-spec"],
    permissions: ["read"],
    authorizedForMissions: true,
    consent: true,
  }, { Cookie: cookie }, 201);
  const ghTest = await call(`/api/connections/${gh.data.connection.id}`, "POST", { action: "test", consent: true }, { Cookie: cookie }, 200);
  assert.equal(ghTest.data.connection.status, "connected");
  assert.equal(ghTest.data.metadata.availableResources[0].id, "acme/mesh-spec");
  const ghRun = await runLiveMissionToCompletion(cookie, [gh.data.connection.id], "Research and summarize our connected GitHub repository README and open issues");
  assert.match(ghRun.missionPlan.sourceSnapshots[0].text, /Mesh Spec/);
  assert.match(ghRun.missionPlan.sourceSnapshots[0].text, /retry backoff/i);
  console.log("PASS: GitHub connector tested and genuinely ingested inside a verified 3-agent mission.");

  // 5. Notion & Slack connectors (including Slack ok:false error check)
  const notion = await call("/api/connections", "POST", {
    name: "Notion Docs",
    kind: "api",
    provider: "notion",
    url: "https://api.notion.com/v1/search",
    authType: "bearer",
    token: "ntn_synthetic_token_123456",
    selectedResources: ["12345678-1234-1234-1234-1234567890ab"],
    permissions: ["read"],
    authorizedForMissions: true,
    consent: true,
  }, { Cookie: cookie }, 201);
  const nTest = await call(`/api/connections/${notion.data.connection.id}`, "POST", { action: "test", consent: true }, { Cookie: cookie }, 200);
  assert.equal(nTest.data.connection.status, "connected");
  const nRun = await runLiveMissionToCompletion(cookie, [notion.data.connection.id], "Research and summarize our Notion product roadmap page");
  assert.match(nRun.missionPlan.sourceSnapshots[0].text, /connector catalog/i);

  const slack = await call("/api/connections", "POST", {
    name: "Slack Engineering",
    kind: "api",
    provider: "slack",
    url: "https://slack.com/api/conversations.list",
    authType: "bearer",
    token: "xoxb-synthetic-token-123456",
    selectedResources: ["C01234567"],
    permissions: ["read"],
    authorizedForMissions: true,
    consent: true,
  }, { Cookie: cookie }, 201);
  const sTest = await call(`/api/connections/${slack.data.connection.id}`, "POST", { action: "test", consent: true }, { Cookie: cookie }, 200);
  assert.equal(sTest.data.connection.status, "connected");
  const sRun = await runLiveMissionToCompletion(cookie, [slack.data.connection.id], "Summarize recent engineering updates from Slack");
  assert.match(sRun.missionPlan.sourceSnapshots[0].text, /Release gate passed/i);

  const badSlack = await call("/api/connections", "POST", {
    name: "Slack Bad Token",
    kind: "api",
    provider: "slack",
    url: "https://slack.com/api/conversations.list",
    authType: "bearer",
    token: "xoxb-bad-token-123",
    permissions: ["read"],
    authorizedForMissions: false,
    consent: true,
  }, { Cookie: cookie }, 201);
  await call(`/api/connections/${badSlack.data.connection.id}`, "POST", { action: "test", consent: true }, { Cookie: cookie }, 502);
  console.log("PASS: Notion & Slack connectors tested and ingested inside verified 3-agent missions (+ Slack ok:false error handling).");

  // 6. Custom REST API with query params + parallel multi-connector fetch inside one mission
  const rest = await call("/api/connections", "POST", {
    name: "Custom Metrics REST",
    kind: "api",
    provider: "custom_rest",
    url: "https://mesh-product.example/metrics",
    authType: "api_key",
    authHeaderName: "X-API-Key",
    token: "rest_test_key_123456",
    queryParams: { window: "7d" },
    permissions: ["read"],
    authorizedForMissions: true,
    consent: true,
  }, { Cookie: cookie }, 201);
  const rTest = await call(`/api/connections/${rest.data.connection.id}`, "POST", { action: "test", consent: true }, { Cookie: cookie }, 200);
  assert.equal(rTest.data.connection.status, "connected");
  const multiRun = await runLiveMissionToCompletion(cookie, [gh.data.connection.id, rest.data.connection.id], "Research both our GitHub spec and custom REST metrics API");
  assert.equal(multiRun.missionPlan.sourceSnapshots.length, 2, "expected parallel fetch of both connectors");
  console.log("PASS: Custom REST API (query params + header) + parallel multi-connector mission fetch verified.");

  // 6b. MCP connector: discover -> explicit allowlist -> execute tool INSIDE a real 3-agent mission
  const mcp = await call("/api/connections", "POST", {
    name: "Controlled MCP Server",
    kind: "mcp",
    provider: "custom_mcp",
    url: "https://mesh-mcp.example/mcp",
    authType: "bearer",
    token: "mcp_synthetic_token_123456",
    permissions: ["list_tools", "read_resources", "call_readonly_tools"],
    authorizedForMissions: true,
    consent: true,
  }, { Cookie: cookie }, 201);
  const mTest = await call(`/api/connections/${mcp.data.connection.id}`, "POST", { action: "test", consent: true }, { Cookie: cookie }, 200);
  assert.equal(mTest.data.connection.status, "connected");
  assert.ok(mTest.data.metadata.tools.some((t: { name: string }) => t.name === "read_attendance"));
  await call(`/api/connections/${mcp.data.connection.id}`, "PATCH", { allowedTools: ["read_attendance"] }, { Cookie: cookie }, 200);
  const mcpRun = await runLiveMissionToCompletion(cookie, [mcp.data.connection.id], "Research metrics from our authorized MCP server");
  assert.match(mcpRun.missionPlan.sourceSnapshots[0].text, /MCP tool output/i);
  console.log("PASS: Remote MCP server discovered, allowlisted, and tool executed inside a verified 3-agent mission.");

  // 7. Disconnect clears credentials & sets status disconnected
  const disc = await call(`/api/connections/${gh.data.connection.id}`, "PATCH", { disconnect: true }, { Cookie: cookie }, 200);
  assert.equal(disc.data.connection.status, "disconnected");
  assert.equal(disc.data.connection.hasToken, false);
  assert.equal(disc.data.connection.authorizedForMissions, false);

  // 8. Scoped inbound Meshmind API keys
  const readKey = await call("/api/api-keys", "POST", { name: "Read Only Key", scopes: ["agents:read"] }, { Cookie: cookie }, 201);
  assert.match(readKey.data.secret, /^mmk_/);
  await call("/api/agents", "GET", undefined, { Authorization: `Bearer ${readKey.data.secret}` }, 200);
  await call("/api/missions", "POST", { objective: "Should fail scope check", documents: [], connectionIds: [] }, { Authorization: `Bearer ${readKey.data.secret}` }, 403);
  await call(`/api/api-keys/${readKey.data.apiKey.id}`, "DELETE", undefined, { Cookie: cookie }, 200);
  await call("/api/agents", "GET", undefined, { Authorization: `Bearer ${readKey.data.secret}` }, 401);
  console.log("PASS: Inbound scoped API keys (create, auth, scope deny 403, revoke 401).");

  // Cleanup connections and logout
  for (const cid of [gh.data.connection.id, notion.data.connection.id, slack.data.connection.id, badSlack.data.connection.id, rest.data.connection.id, mcp.data.connection.id]) {
    await call(`/api/connections/${cid}`, "DELETE", undefined, { Cookie: cookie }, 200);
  }
  await call("/api/settings/provider", "DELETE", undefined, { Cookie: cookie }, 200);
  await call("/api/session/logout", "POST", {}, { Cookie: cookie }, 200);
}

main().catch(err => { console.error(err); process.exitCode = 1; });
