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
  const run = result.data.run as { id: string; version: number; state: string; reputation: { delta: number; agentId:string }[]; verification?: {pass: boolean;checks:{field:string;pass:boolean}[]}; reviews:{authorId:string;targetId:string;rating:number}[]; events:{kind:string;accepted:boolean;reason:string;evidence?:unknown;agentId?:string}[]; report?:unknown; scenario:string; reviewedAt:string|null };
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
    assert.equal(agents.length, 13);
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
    assert.equal(run.reviews.length,1);
    assert.ok(run.events.some(event=>event.kind==="review_decision"&&event.accepted));
    assert.ok(run.events.some(event=>event.kind==="review_decision"&&!event.accepted&&event.reason==="duplicate"));
    status(await call(path + "/step", "POST", { version: run.version }, a), 409);
    const createSecond = await call("/api/runs", "POST", {}, a); status(createSecond, 201);
    const secondPath = "/api/runs/" + resultRun(createSecond).id;
    const cancel = await call(secondPath + "/cancel", "POST", {}, a); status(cancel, 200);
    const cancelled = resultRun(cancel);
    assert.equal(cancelled.state, "CANCELLED"); assert.equal(cancelled.reputation.length, 0);
    status(await call(secondPath + "/step", "POST", { version: cancelled.version }, a), 409);
    // Same persistent route, session ownership, nonce boundary, verifier and ledger.
    status(await call("/api/runs", "POST", {scenario:"bad-work",mode:"live"}, b), 400);
    status(await call("/api/runs", "POST", {scenario:"unknown"}, b), 400);
    for(const scenario of ["impersonation","fake-reviews","bad-work"] as const) {
      const before = (await call("/api/agents","GET",undefined,b)).data.agents as {id:string;reputation:number}[];
      const started = await call("/api/runs","POST",{scenario,depth:scenario==="bad-work"?"thorough":"standard"},b); status(started,201);
      let attack = resultRun(started); const attackPath="/api/runs/"+attack.id;
      status(await call(attackPath,"GET",undefined,a),404);
      for(let step=0;step<5&&["QUEUED","DISCOVERING","ANALYZING","VERIFYING"].includes(attack.state);step++){
        const response=await call(attackPath+"/step","POST",{version:attack.version},b);status(response,200);attack=resultRun(response);
      }
      assert.equal(attack.state,"REJECTED",scenario);
      assert.equal(attack.scenario,scenario);
      assert.equal(attack.reviews.length,0);
      const evidence=attack.events.find(event=>event.kind==="attack_result");
      assert.ok(evidence?.accepted,scenario+" did not pass");
      assert.equal((evidence.evidence as {passed:boolean}).passed,true);
      const after=(await call("/api/agents","GET",undefined,b)).data.agents as {id:string;reputation:number}[];
      if(scenario==="bad-work"){
        assert.equal(attack.verification?.pass,false);
        assert.equal(attack.verification?.checks.length,9);
        assert.equal(attack.reputation.length,1);
        assert.equal(attack.reputation[0].delta,-15);
        assert.equal(after.find(agent=>agent.id===attack.reputation[0].agentId)?.reputation,35);
      }else{
        assert.equal(attack.reputation.length,0);
        assert.equal(attack.report,null);
        assert.ok(before.every(old=>after.find(agent=>agent.id===old.id)?.reputation===old.reputation));
        if(scenario==="impersonation"){
          assert.ok(attack.events.some(event=>event.kind==="impersonation_probe"&&!event.accepted&&event.reason==="bad_signature"&&!event.agentId));
          assert.ok(attack.events.some(event=>event.kind==="replay_probe"&&!event.accepted&&event.reason==="replay"));
        }else{
          assert.equal(attack.events.filter(event=>event.kind==="review_decision"&&!event.accepted).length,4);
        }
      }
      status(await call(attackPath+"/step","POST",{version:attack.version},b),409);
      const persisted=resultRun(await call(attackPath,"GET",undefined,b));
      assert.deepEqual(persisted.reputation,attack.reputation);
      status(await call(attackPath+"/review","POST",{},a),404);
      const acknowledged=await call(attackPath+"/review","POST",{},b);status(acknowledged,200);
      const reviewed=resultRun(acknowledged);assert.ok(reviewed.reviewedAt);
      const duplicateReview=await call(attackPath+"/review","POST",{},b);status(duplicateReview,200);
      assert.equal(resultRun(duplicateReview).reviewedAt,reviewed.reviewedAt);
      assert.deepEqual(reviewed.reputation,attack.reputation);
      console.log("PASS: persistent "+scenario+" — stored evidence, no unintended credit.");
    }
    const firstAgent=agents[0];
    status(await call("/api/agents/"+firstAgent.id,"PATCH",{enabled:false},b),404);
    status(await call("/api/agents/"+firstAgent.id,"PATCH",{enabled:false},a,"https://wrong-origin.invalid"),403);
    const revoked=await call("/api/agents/"+firstAgent.id,"PATCH",{enabled:false},a);status(revoked,200);
    assert.equal((revoked.data.agents as {id:string;enabled:boolean}[]).find(agent=>agent.id===firstAgent.id)?.enabled,false);
    const restored=await call("/api/agents/"+firstAgent.id,"PATCH",{enabled:true},a);status(restored,200);
    assert.equal((restored.data.agents as {id:string;enabled:boolean}[]).find(agent=>agent.id===firstAgent.id)?.enabled,true);
    console.log("PASS: scoped access revocation, review acknowledgement and thorough checks.");
    status(await call("/api/session/logout", "POST", {}, a), 200);
    status(await call("/api/agents", "GET", undefined, a), 401);
    a = "";
    console.log("PASS: origin gate, session isolation, safe agent DTOs, cross-session IDOR, duplicate active run, concurrent stale step, verified 3-agent mission, terminal replay, cancellation, logout.");
  } finally {
    for (const cookie of [a, b]) { if (cookie) await call("/api/session/logout", "POST", {}, cookie).catch(() => undefined); }
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message : "Backend smoke test failed"); process.exitCode = 1; });
