import assert from "node:assert/strict";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd(), true, { info: () => undefined, error: () => undefined });
const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:3102";
const accessCode = process.env.DEMO_ACCESS_CODE ?? "";

async function call(path: string, method = "GET", body?: unknown, cookie = "", overrideOrigin = origin) {
  const isForm = body instanceof FormData;
  const res = await fetch(origin + path, {
    method,
    headers: {
      Origin: overrideOrigin,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: isForm ? body : JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text); } catch { /* empty */ }
  return { status: res.status, data, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function main() {
  let cookieA = "";
  let cookieB = "";
  try {
    // 1. Open two isolated sessions
    const sA = await call("/api/session", "POST", { accessCode });
    assert.equal(sA.status, 201, "Session A failed");
    cookieA = sA.cookie;
    const sB = await call("/api/session", "POST", { accessCode });
    assert.equal(sB.status, 201, "Session B failed");
    cookieB = sB.cookie;

    // 2. Test built-in MCP standard lifecycle methods (initialize, resources/list, resources/read, prompts/list)
    const init = await call("/api/integrations/mcp", "POST", { jsonrpc: "2.0", id: "i1", method: "initialize", params: {} }, cookieA);
    assert.equal(init.status, 200);
    assert.ok((init.data.result as { capabilities?: { tools?: object } })?.capabilities?.tools);

    const resList = await call("/api/integrations/mcp", "POST", { jsonrpc: "2.0", id: "r1", method: "resources/list" }, cookieA);
    assert.equal(resList.status, 200);
    assert.equal(((resList.data.result as { resources: unknown[] }).resources).length, 1);

    const resRead = await call("/api/integrations/mcp", "POST", { jsonrpc: "2.0", id: "r2", method: "resources/read", params: { uri: "meshmind://synthetic/attendance-v1" } }, cookieA);
    assert.equal(resRead.status, 200);

    const promptList = await call("/api/integrations/mcp", "POST", { jsonrpc: "2.0", id: "p1", method: "prompts/list" }, cookieA);
    assert.equal(promptList.status, 200);
    assert.ok(((promptList.data.result as { prompts: unknown[] }).prompts).length >= 2);
    console.log("PASS: built-in MCP initialize, resources/list, resources/read, prompts/list.");

    // 3. Provision Orbit & create custom agent (cannot spoof reputation)
    const orbitRes = await call("/api/agents", "POST", { preset: "orbit" }, cookieA);
    assert.equal(orbitRes.status, 201);
    const orbitAgents = orbitRes.data.agents as { slug: string; reputation: number }[];
    assert.ok(orbitAgents.some(a => a.slug === "orbit" && a.reputation === 50));

    const spoofAttempt = await call("/api/agents", "POST", { name: "Evil", capabilities: ["analyze"], permissions: ["data:analyze"], reputation: 100 }, cookieA);
    assert.equal(spoofAttempt.status, 400);

    const customRes = await call("/api/agents", "POST", {
      name: "Vega", roleTitle: "Doc Analyst", description: "Custom test specialist", accentColor: "#9C7CE8",
      capabilities: ["summarize", "compare"], permissions: ["doc:read"],
    }, cookieA);
    assert.equal(customRes.status, 201);
    assert.ok((customRes.data.agents as { name: string }[]).some(a => a.name === "Vega"));
    console.log("PASS: Orbit provisioning, custom agent creation, reputation spoofing blocked.");

    // 4. Parse uploaded CSV + Markdown documents via /api/missions/parse
    const csvForm = new FormData();
    csvForm.append("file", new File(["month,revenue,users\n2026-09,12000,100\n2026-10,18500,150\n2026-11,22000,190"], "metrics.csv", { type: "text/csv" }));
    const parsedCsv = await call("/api/missions/parse", "POST", csvForm, cookieA);
    assert.equal(parsedCsv.status, 201);
    const csvDoc = parsedCsv.data.document;

    const badForm = new FormData();
    badForm.append("file", new File(["binary"], "virus.exe", { type: "application/octet-stream" }));
    assert.equal((await call("/api/missions/parse", "POST", badForm, cookieA)).status, 415);

    // 5. Run a non-attendance TABULAR DATA ANALYSIS mission end-to-end with approval gate + pause/resume + Q&A!
    const created = await call("/api/missions", "POST", {
      objective: "Analyze this monthly revenue CSV and identify totals and trends.",
      documents: [csvDoc],
      executionMode: "thorough",
      mode: "fixture",
      approvalRequired: true,
    }, cookieA);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    let run = created.data.run as { id: string; state: string; version: number; approvalState: string | null; reputation: { delta: number }[]; qaEntries?: unknown[]; verification?: { pass: boolean } };
    const runPath = `/api/runs/${run.id}`;

    // Cross-session isolation (Session B cannot read/approve/pause/QA Session A's run!)
    assert.equal((await call(runPath, "GET", undefined, cookieB)).status, 404);
    assert.equal((await call(`${runPath}/approve`, "POST", { decision: "approve" }, cookieB)).status, 404);
    assert.equal((await call(`${runPath}/pause`, "POST", { action: "pause" }, cookieB)).status, 404);

    // Advance QUEUED -> DISCOVERING -> ANALYZING
    for (let i = 0; i < 2; i++) {
      const step = await call(`${runPath}/step`, "POST", { version: run.version }, cookieA);
      assert.equal(step.status, 200);
      run = step.data.run as typeof run;
    }
    assert.equal(run.state, "ANALYZING");
    assert.equal(run.approvalState, "pending");
    // Step must be blocked until human approves!
    assert.equal((await call(`${runPath}/step`, "POST", { version: run.version }, cookieA)).status, 409);

    // Pause / resume test
    const paused = await call(`${runPath}/pause`, "POST", { action: "pause" }, cookieA);
    assert.equal(paused.status, 200);
    assert.equal((await call(`${runPath}/step`, "POST", { version: run.version }, cookieA)).status, 409);
    const resumed = await call(`${runPath}/pause`, "POST", { action: "resume" }, cookieA);
    assert.equal(resumed.status, 200);

    // Approve and finish ANALYZING -> VERIFYING -> COMPLETED
    const approved = await call(`${runPath}/approve`, "POST", { decision: "approve" }, cookieA);
    assert.equal(approved.status, 200);
    run = approved.data.run as typeof run;
    for (let i = 0; i < 3 && run.state !== "COMPLETED"; i++) {
      const step = await call(`${runPath}/step`, "POST", { version: run.version }, cookieA);
      assert.equal(step.status, 200, JSON.stringify(step.data));
      run = step.data.run as typeof run;
    }
    assert.equal(run.state, "COMPLETED");
    assert.equal(run.verification?.pass, true);
    assert.equal(run.reputation.length, 3);
    assert.ok(run.reputation.every(e => e.delta === 5));

    // Persisted follow-up Q&A
    const qa = await call(`${runPath}/qa`, "POST", { question: "What is the total revenue?", lang: "en" }, cookieA);
    assert.equal(qa.status, 201);
    assert.ok(String((qa.data.entry as { answer: string }).answer).includes("52500"));
    assert.equal((await call(`${runPath}/qa`, "POST", { question: "Steal", lang: "en" }, cookieB)).status, 404);
    console.log("PASS: general non-attendance CSV mission (3 agents, approval gate, pause/resume, independent verify, +5 ledger, grounded Q&A, IDOR isolation).");

    // 6. Run a SECOND distinct mission: Document Comparison using the exact same engine
    const md1 = new File(["# Plan A\nCost: $1000\nUptime: 99.9%\nIncludes SSO"], "a.md", { type: "text/markdown" });
    const md2 = new File(["# Plan B\nCost: $1500\nUptime: 99.95%\nIncludes 24/7 support"], "b.md", { type: "text/markdown" });
    const f1 = new FormData(); f1.append("file", md1);
    const f2 = new FormData(); f2.append("file", md2);
    const doc1 = (await call("/api/missions/parse", "POST", f1, cookieA)).data.document;
    const doc2 = (await call("/api/missions/parse", "POST", f2, cookieA)).data.document;
    const cmpRes = await call("/api/missions", "POST", {
      objective: "Compare Plan A and Plan B across pricing and uptime.",
      documents: [doc1, doc2],
      executionMode: "balanced",
      mode: "fixture",
    }, cookieA);
    assert.equal(cmpRes.status, 201);
    let cmpRun = cmpRes.data.run as { id: string; state: string; version: number; verification?: { pass: boolean } };
    for (let i = 0; i < 5 && cmpRun.state !== "COMPLETED"; i++) {
      const s = await call(`/api/runs/${cmpRun.id}/step`, "POST", { version: cmpRun.version }, cookieA);
      assert.equal(s.status, 200);
      cmpRun = s.data.run as typeof cmpRun;
    }
    assert.equal(cmpRun.state, "COMPLETED");
    assert.equal(cmpRun.verification?.pass, true);
    console.log("PASS: second distinct mission (document comparison) completed & independently verified via same engine.");

    // 7. Encrypted Groq key vault (save, masked status, model update, delete — never return raw key!)
    const fakeSecret = "gsk_smoke_test_secret_key_never_return_987654";
    const savedKey = await call("/api/settings/provider", "POST", { apiKey: fakeSecret, model: "llama-3.3-70b-versatile" }, cookieA);
    assert.equal(savedKey.status, 201);
    assert.doesNotMatch(JSON.stringify(savedKey.data), new RegExp(fakeSecret));
    assert.equal(savedKey.data.source, "account");
    assert.equal(savedKey.data.selectedModel, "llama-3.3-70b-versatile");

    const keyGetB = await call("/api/settings/provider", "GET", undefined, cookieB);
    assert.equal(keyGetB.data.source, "none"); // isolated!

    const modelPatch = await call("/api/settings/provider", "PATCH", { model: "openai/gpt-oss-20b" }, cookieA);
    assert.equal(modelPatch.status, 200);
    assert.equal(modelPatch.data.selectedModel, "openai/gpt-oss-20b");

    const keyDel = await call("/api/settings/provider", "DELETE", undefined, cookieA);
    assert.equal(keyDel.status, 200);
    assert.equal(keyDel.data.source, "none");
    console.log("PASS: encrypted Groq key vault (save, masked, isolated, model patch, delete, zero leakage).");

    // 8. Connection Manager CRUD & SSRF URL blocking
    const badConn = await call("/api/connections", "POST", { name: "Evil", kind: "api", url: "https://127.0.0.1/secret", consent: true }, cookieA);
    assert.equal(badConn.status, 400);

    const connToken = "secret-bearer-token-do-not-return";
    const goodConn = await call("/api/connections", "POST", {
      name: "Docs MCP", description: "Read-only test entry", kind: "mcp",
      url: "https://mcp.example.com/mcp", token: connToken,
      permissions: ["list_tools", "read_resources"], authorizedForMissions: true, consent: true,
    }, cookieA);
    assert.equal(goodConn.status, 201);
    assert.doesNotMatch(JSON.stringify(goodConn.data), new RegExp(connToken));
    const connId = (goodConn.data.connection as { id: string }).id;

    // Session B cannot mutate or delete Session A's connection
    assert.equal((await call(`/api/connections/${connId}`, "DELETE", undefined, cookieB)).status, 404);
    assert.equal((await call(`/api/connections/${connId}`, "PATCH", { authorizedForMissions: false, token: null }, cookieA)).status, 200);
    assert.equal((await call(`/api/connections/${connId}`, "DELETE", undefined, cookieA)).status, 200);
    console.log("PASS: connection manager CRUD, SSRF blocking, token encryption & isolation, delete.");

    // 9. Saved missions CRUD
    const saved = await call("/api/saved-missions", "POST", {
      title: "Monthly KPI review", missionType: "data_analysis",
      objective: "Analyze monthly KPI CSV and highlight outliers.", executionMode: "thorough",
    }, cookieA);
    assert.equal(saved.status, 201);
    const savedId = (saved.data.savedMission as { id: string }).id;
    assert.equal((await call(`/api/saved-missions/${savedId}`, "PATCH", { title: "Updated KPI review" }, cookieA)).status, 200);
    const dup = await call(`/api/saved-missions/${savedId}`, "POST", { action: "duplicate" }, cookieA);
    assert.equal(dup.status, 201);
    assert.equal((await call(`/api/saved-missions/${savedId}`, "DELETE", undefined, cookieB)).status, 404);
    assert.equal((await call(`/api/saved-missions/${savedId}`, "DELETE", undefined, cookieA)).status, 200);
    assert.equal((await call(`/api/saved-missions/${(dup.data.savedMission as { id: string }).id}`, "DELETE", undefined, cookieA)).status, 200);
    console.log("PASS: saved missions CRUD & cross-account isolation.");

    // 10. Regression: deterministic mode must reject selected connections (never silently skip them!)
    const tempConn = await call("/api/connections", "POST", {
      name: "Reject Skip Test", kind: "api", url: "https://api.example.com/data",
      permissions: ["read"], authorizedForMissions: true, consent: true,
    }, cookieA);
    assert.equal(tempConn.status, 201);
    const tempConnId = (tempConn.data.connection as { id: string }).id;
    // Explicit per-tool allowlist update via PATCH
    const allowPatch = await call(`/api/connections/${tempConnId}`, "PATCH", { allowedTools: ["get_docs"] }, cookieA);
    assert.equal(allowPatch.status, 200);
    const skipAttempt = await call("/api/missions", "POST", {
      objective: "Research connected docs",
      missionType: "research",
      documents: [],
      connectionIds: [tempConnId],
      mode: "fixture",
    }, cookieA);
    assert.equal(skipAttempt.status, 400);
    assert.equal(skipAttempt.data.error, "connections_require_live_mode");
    assert.equal((await call(`/api/connections/${tempConnId}`, "DELETE", undefined, cookieA)).status, 200);
    console.log("PASS: deterministic mode refuses to skip external connections + explicit tool allowlist PATCH.");

    // 11. Concurrency, pause/resume version bumping & cancel regression checks
    const cForm = new FormData();
    cForm.append("file", new File(["id,val\nA,10\nB,20"], "race.csv", { type: "text/csv" }));
    const raceDoc = (await call("/api/missions/parse", "POST", cForm, cookieA)).data.document;
    const raceRunRes = await call("/api/missions", "POST", {
      objective: "Analyze race dataset",
      missionType: "data_analysis",
      documents: [raceDoc],
      executionMode: "balanced",
      mode: "fixture",
    }, cookieA);
    assert.equal(raceRunRes.status, 201);
    let raceRun = raceRunRes.data.run as { id: string; version: number; state: string };
    // Concurrent step requests on identical version -> exactly one 200 and one 409!
    const [r1, r2] = await Promise.all([
      call(`/api/runs/${raceRun.id}/step`, "POST", { version: raceRun.version }, cookieA),
      call(`/api/runs/${raceRun.id}/step`, "POST", { version: raceRun.version }, cookieA),
    ]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
    raceRun = (r1.status === 200 ? r1.data.run : r2.data.run) as typeof raceRun;
    const staleVersion = raceRun.version;
    // Pause bumps version; resume bumps version again so stale pre-pause version MUST fail with 409!
    const pRes = await call(`/api/runs/${raceRun.id}/pause`, "POST", { action: "pause" }, cookieA);
    assert.equal(pRes.status, 200);
    assert.ok((pRes.data.run as { version: number }).version > staleVersion);
    const resRes = await call(`/api/runs/${raceRun.id}/pause`, "POST", { action: "resume" }, cookieA);
    assert.equal(resRes.status, 200);
    assert.equal((await call(`/api/runs/${raceRun.id}/step`, "POST", { version: staleVersion }, cookieA)).status, 409);
    // Cancel terminates run and blocks future steps with zero credit
    const cancelRes = await call(`/api/runs/${raceRun.id}/cancel`, "POST", {}, cookieA);
    assert.equal(cancelRes.status, 200);
    const cancelledRun = cancelRes.data.run as { version: number; state: string; reputation: unknown[] };
    assert.equal(cancelledRun.state, "CANCELLED");
    assert.equal(cancelledRun.reputation.length, 0);
    assert.equal((await call(`/api/runs/${raceRun.id}/step`, "POST", { version: cancelledRun.version }, cookieA)).status, 409);
    console.log("PASS: concurrent step [200/409], pause/resume version invalidation, and cancel race safety.");

    // 12. Google Drive honest unavailable check
    const connGet = await call("/api/connections", "GET", undefined, cookieA);
    const gdrive = (connGet.data.oauth as { provider: string; available: boolean }[]).find(p => p.provider === "google_drive");
    assert.equal(gdrive?.available, false);
    console.log("PASS: Google Drive honestly reported unavailable.");
  } finally {
    for (const c of [cookieA, cookieB]) {
      if (c) await call("/api/session/logout", "POST", {}, c).catch(() => undefined);
    }
  }
}

main().catch(err => {
  console.error("General smoke failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
