import assert from "node:assert/strict";

const origin = process.env.APP_ORIGIN ?? "";
if (origin !== "http://127.0.0.1:3102" || process.env.SUPABASE_AUTH_URL !== "https://abcdefghijklmnopqrst.supabase.co") {
  throw new Error("Run only with the controlled local provider harness.");
}
const pass = "Strong-product-password-123";

async function call(path: string, method = "GET", body?: object, cookie = "", expected?: number) {
  const r = await fetch(origin + path, {
    method,
    headers: {
      Origin: origin,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text); } catch { /* empty */ }
  if (expected !== undefined) assert.equal(r.status, expected, `${method} ${path}: expected ${expected}, got ${r.status} (${JSON.stringify(data)})`);
  return { status: r.status, data, cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function main() {
  // 1. Login User A (publisher) and User B (collaborator)
  const loginA = await call("/api/session/product", "POST", { action: "login", email: "publisher-a@example.com", password: pass }, "", 200);
  const cookieA = loginA.cookie;
  const loginB = await call("/api/session/product", "POST", { action: "login", email: "collaborator-b@example.com", password: pass }, "", 200);
  const cookieB = loginB.cookie;

  // 2. Verify /demo and /preview redirect cleanly into the unified product
  const demoRedir = await fetch(origin + "/demo", { redirect: "manual" });
  assert.ok([302, 303, 307, 308].includes(demoRedir.status), `/demo expected redirect, got ${demoRedir.status}`);
  assert.match(demoRedir.headers.get("location") ?? "", /\/workspace\?tab=lab$/);
  const previewRedir = await fetch(origin + "/preview", { redirect: "manual" });
  assert.ok([302, 303, 307, 308].includes(previewRedir.status), `/preview expected redirect, got ${previewRedir.status}`);
  assert.match(previewRedir.headers.get("location") ?? "", /\/workspace$/);

  // 3. User A registers a shared (network-visible) custom agent with model, instructions & optional secret token
  const createA = await call("/api/agents", "POST", {
    name: "NovaNet",
    roleTitle: "Network Strategist",
    description: "Shared planning specialist for cross-account missions",
    accentColor: "#E85D32",
    visibility: "network",
    model: "openai/gpt-oss-20b",
    instructions: "Structure concise action steps and honor security policy.",
    externalEndpoint: "https://mesh-product.example/agent",
    externalAuthToken: "secret-agent-bearer-token-xyz",
    capabilities: ["plan", "summarize"],
    permissions: ["mission:plan", "doc:read"],
  }, cookieA, 201);
  const agentsA = createA.data.agents as Array<{ id: string; name: string; visibility: string; reputation: number; hasExternalAuth: boolean; encryptedAuthToken?: string }>;
  const shared = agentsA.find(a => a.name === "NovaNet");
  assert.ok(shared, "NovaNet created");
  assert.equal(shared.visibility, "network");
  assert.equal(shared.hasExternalAuth, true);
  assert.equal(shared.encryptedAuthToken, undefined, "encryptedAuthToken must never leak");

  // Also create a PRIVATE agent for User A — must NOT appear in User B's networkAgents!
  await call("/api/agents", "POST", {
    name: "HiddenPrivate",
    roleTitle: "Private Analyst",
    visibility: "private",
    capabilities: ["analyze"],
    permissions: ["data:analyze"],
  }, cookieA, 201);

  // 4. User B discovers User A's shared agent ONLY, with zero secret or sessionId leakage!
  const listB = await call("/api/agents", "GET", undefined, cookieB, 200);
  const netB = listB.data.networkAgents as Array<{ id: string; name: string; reputation: number; sessionId?: string; encryptedKey?: string; encryptedAuthToken?: string; externalEndpoint?: string }>;
  const found = netB.find(a => a.id === shared.id);
  assert.ok(found, "User B sees User A's shared agent");
  assert.equal(netB.some(a => a.name === "HiddenPrivate"), false, "Private agent must NEVER leak across accounts");
  assert.equal(found.sessionId, undefined, "sessionId must not leak");
  assert.equal(found.encryptedKey, undefined, "encryptedKey must not leak");
  assert.equal(found.encryptedAuthToken, undefined, "encryptedAuthToken must not leak");
  assert.equal(found.externalEndpoint, undefined, "private externalEndpoint must not leak");
  const initialSharedRep = found.reputation;

  // 5. User B runs an attachment-free collaborative mission consulting User A's shared agent!
  const objective = "Draft a 3-step API rollout checklist; confirm security review; verify monitoring.";
  const created = await call("/api/missions", "POST", {
    objective,
    networkAgentIds: [shared.id],
    executionMode: "balanced",
    mode: "fixture",
  }, cookieB, 201);
  let run = created.data.run as { id: string; state: string; version: number; verification?: { pass: boolean }; networkDelegations?: Array<{ status: string; reputationDelta: number }>; events: Array<{ kind: string; evidence?: { duplicateDigest?: boolean } }> };
  for (let i = 0; i < 4; i++) {
    const step = await call(`/api/runs/${run.id}/step`, "POST", { version: run.version }, cookieB, 200);
    run = step.data.run as typeof run;
  }
  assert.equal(run.state, "COMPLETED");
  assert.equal(run.verification?.pass, true);
  assert.equal(run.networkDelegations?.[0]?.status, "completed");
  assert.equal(run.networkDelegations?.[0]?.reputationDelta, 5);

  // Verify User A sees the +5 network reputation increase on NovaNet!
  const checkA = await call("/api/agents", "GET", undefined, cookieA, 200);
  const updatedShared = (checkA.data.agents as Array<{ id: string; reputation: number }>).find(a => a.id === shared.id);
  assert.equal(updatedShared?.reputation, initialSharedRep + 5, "Shared agent earns +5 network reputation after verified mission");

  // 6. Anti-farming: User B repeats the exact same objective -> ZERO repeat reputation!
  const dupCreate = await call("/api/missions", "POST", {
    objective,
    networkAgentIds: [shared.id],
    executionMode: "balanced",
    mode: "fixture",
  }, cookieB, 201);
  let dupRun = dupCreate.data.run as typeof run;
  for (let i = 0; i < 4; i++) {
    const step = await call(`/api/runs/${dupRun.id}/step`, "POST", { version: dupRun.version }, cookieB, 200);
    dupRun = step.data.run as typeof run;
  }
  assert.equal(dupRun.state, "COMPLETED");
  assert.equal(dupRun.networkDelegations?.[0]?.reputationDelta, 0, "Duplicate digest must NOT farm repeat network credit");
  const dupEv = dupRun.events.find(e => e.kind === "mission_result");
  assert.equal(dupEv?.evidence?.duplicateDigest, true, "Duplicate digest logged honestly");

  // 7. Cancellation blocks subsequent step and cancels pending NetworkDelegation
  const toCancel = await call("/api/missions", "POST", {
    objective: "Outline incident response playbook; test escalation path; review logs.",
    networkAgentIds: [shared.id],
    mode: "fixture",
  }, cookieB, 201);
  let cRun = toCancel.data.run as typeof run;
  const s1 = await call(`/api/runs/${cRun.id}/step`, "POST", { version: cRun.version }, cookieB, 200);
  cRun = s1.data.run as typeof run;
  const s2 = await call(`/api/runs/${cRun.id}/step`, "POST", { version: cRun.version }, cookieB, 200);
  cRun = s2.data.run as typeof run;
  const cancelled = await call(`/api/runs/${cRun.id}/cancel`, "POST", {}, cookieB, 200);
  cRun = cancelled.data.run as typeof run;
  assert.equal(cRun.state, "CANCELLED");
  assert.equal(cRun.networkDelegations?.[0]?.status, "cancelled");
  await call(`/api/runs/${cRun.id}/step`, "POST", { version: cRun.version }, cookieB, 409);

  // 8. Missing connector honesty ("analyze my connected Notion books page" with no Notion connected)
  await call("/api/missions", "POST", { objective: "Analyze my connected Notion books page", mode: "fixture" }, cookieB, 400);

  // 9. Authenticated in-product Attack Lab reproduces all 3 mandatory attacks cleanly
  for (const [scenario, expected] of [
    ["impersonation", "impersonation_and_replay_rejected"],
    ["fake-reviews", "unearned_reviews_rejected"],
    ["bad-work", "bad_work_rejected"],
  ] as const) {
    const atk = await call("/api/security/attack", "POST", { scenario }, cookieB, 200);
    assert.equal((atk.data.attack as { outcome: string }).outcome, expected);
    assert.equal(atk.data.isolated, true);
  }

  for (const c of [cookieA, cookieB]) await call("/api/session/logout", "POST", {}, c, 200);
  console.log("PASS: cross-account shared agent discovery & privacy, attachment-free 3-agent mission + network delegation (+5 rep), anti-farming (0 on dup), cancellation, missing-connector honesty, /demo & /preview redirects, authenticated Attack Lab (all 3 scenarios).");
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
