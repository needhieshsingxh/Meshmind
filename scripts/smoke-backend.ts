import { loadEnvConfig } from "@next/env";
import assert from "node:assert/strict";

loadEnvConfig(process.cwd(), true, { info: () => undefined, error: () => console.error("An environment file could not be parsed; check its formatting.") });
const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
const accessCode = process.env.DEMO_ACCESS_CODE;
if (!accessCode) throw new Error("Configure DEMO_ACCESS_CODE before running the isolated backend smoke test.");
type Result = { status: number; data: Record<string, unknown>; cookie: string };
async function call(path: string, method = "GET", body?: object, cookie = "", overrideOrigin = origin): Promise<Result> {
  const response = await fetch(origin + path, {
    method,
    headers: { Origin: overrideOrigin, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "manual",
  });
  const data = await response.json() as Record<string, unknown>;
  const setCookie = response.headers.get("set-cookie") ?? "";
  // Only opaque cookie kept in process memory. Never log it or responses containing credentials.
  return { status: response.status, data, cookie: setCookie.split(";")[0] };
}
function status(result: Result, code: number) { assert.equal(result.status, code, String(result.data.error ?? "unexpected_status")); }
function resultRun(result: Result) {
  const run = result.data.run as { id: string; version: number; state: string; reputation: { delta: number }[]; verification?: {pass: boolean} };
  assert.ok(run?.id); return run;
}
async function main() {
  let a = "", b = "";
  try {
    status(await call("/api/agents"), 401);
    status(await call("/api/session", "POST", { accessCode }, "", "https://wrong-origin.invalid"), 403);
    const first = await call("/api/session", "POST", { accessCode }); status(first, 201); a = first.cookie; assert.ok(a);
    const second = await call("/api/session", "POST", { accessCode }); status(second, 201); b = second.cookie; assert.ok(b);
    const directory = await call("/api/agents", "GET", undefined, a); status(directory, 200);
    const agents = directory.data.agents as { id: string; fingerprint: string; reputation: number }[];
    assert.equal(agents.length, 6);
    assert.ok(agents.every(agent => agent.reputation === 50 && !!agent.fingerprint));
    assert.doesNotMatch(JSON.stringify(directory.data), /encryptedKey|privateKey|tokenHash/);
    const created = await call("/api/runs", "POST", {}, a); status(created, 201);
    let run = resultRun(created); assert.equal(run.state, "QUEUED");
    const path = "/api/runs/" + run.id;
    status(await call(path, "GET", undefined, b), 404);
    status(await call(path + "/step", "POST", { version: run.version }, b), 404);
    status(await call(path + "/cancel", "POST", {}, b), 404);
    status(await call("/api/runs", "POST", {}, a), 409);
    const duplicate = await Promise.all([call(path + "/step", "POST", { version: run.version }, a), call(path + "/step", "POST", { version: run.version }, a)]);
    assert.deepEqual(duplicate.map(res => res.status).sort(), [200, 409]);
    run = resultRun(duplicate.find(res => res.status === 200)!);
    for (let step = 0; step < 4 && run.state !== "COMPLETED"; step++) {
      const result = await call(path + "/step", "POST", { version: run.version }, a); status(result, 200); run = resultRun(result);
    }
    assert.equal(run.state, "COMPLETED");
    assert.equal(run.verification?.pass, true);
    assert.equal(run.reputation.length, 3);
    assert.ok(run.reputation.every(event => event.delta === 5));
    status(await call(path + "/step", "POST", { version: run.version }, a), 409);
    const createSecond = await call("/api/runs", "POST", {}, a); status(createSecond, 201);
    const secondPath = "/api/runs/" + resultRun(createSecond).id;
    const cancel = await call(secondPath + "/cancel", "POST", {}, a); status(cancel, 200);
    const cancelled = resultRun(cancel);
    assert.equal(cancelled.state, "CANCELLED"); assert.equal(cancelled.reputation.length, 0);
    status(await call(secondPath + "/step", "POST", { version: cancelled.version }, a), 409);
    status(await call("/api/session/logout", "POST", {}, a), 200);
    status(await call("/api/agents", "GET", undefined, a), 401);
    a = "";
    console.log("PASS: origin gate, session isolation, safe agent DTOs, cross-session IDOR, duplicate active run, concurrent stale step, verified 3-agent mission, terminal replay, cancellation, logout.");
  } finally {
    for (const cookie of [a, b]) { if (cookie) await call("/api/session/logout", "POST", {}, cookie).catch(() => undefined); }
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message : "Backend smoke test failed"); process.exitCode = 1; });
