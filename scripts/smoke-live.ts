import assert from "node:assert/strict";
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd(), true, { info:()=>undefined,error:()=>console.error("Environment file could not be loaded; values hidden.") });
const origin=process.env.APP_ORIGIN || "http://localhost:3000";
const accessCode=process.env.DEMO_ACCESS_CODE;
if (!accessCode || process.env.GROQ_LIVE_ENABLED!=="true") throw new Error("Set the demo code and explicitly enable Groq before requesting a live mission.");
const controlled=process.argv.includes("--controlled-mock");
if(controlled && process.env.MESHMIND_CONTROLLED_MOCK!=="1") throw new Error("Controlled mock suite requires the disposable mock harness.");
let cookie="";
type Run = {id:string;version:number;state:string;threshold:number;mode:string;liveAttempts:number;report:unknown;verification?:{pass:boolean};reputation:{delta:number}[];events:{kind:string;accepted:boolean;reason:string}[]};
async function call(path:string,body?:object) {
  const response=await fetch(origin+path,{method:body?"POST":"GET",headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const header=response.headers.get("set-cookie");
  if(header)cookie=header.split(";")[0];
  const data=await response.json() as {run?:Run;error?:string};
  return {status:response.status,data};
}
async function step(run:Run){
  const r=await call("/api/runs/"+run.id+"/step",{version:run.version});
  assert.equal(r.status,200,r.data.error??"step failed");
  return r.data.run!;
}
async function create(threshold=75) {
  const r=await call("/api/runs",{mode:"live",threshold});
  assert.equal(r.status,201,r.data.error??"create failed");
  let run=await step(r.data.run!);
  run=await step(run);
  assert.equal(run.state,"ANALYZING");
  return run;
}
async function main(){
  try{
    const opened=await call("/api/session",{accessCode});
    assert.equal(opened.status,201);
    let run=await create();
    // A real user run requests exactly one model response. No automatic retries.
    run=await step(run);
    if(run.state!=="VERIFYING") {
      assert.equal(run.state,"FAILED");
      assert.equal(run.reputation.length,0);
      throw new Error("Live provider failed: "+(run.events.find(event=>event.kind==="provider_failure")?.reason??"unknown"));
    }
    run=await step(run);
    assert.equal(run.liveAttempts,1);
    assert.equal(run.mode,"live");
    assert.ok(run.events.some(event=>event.kind==="inference_finished"));
    assert.equal(run.state,"COMPLETED","Provider response did not pass independent checks");
    assert.equal(run.verification?.pass,true);
    assert.equal(run.reputation.length,3);
    console.log("PASS: live-mode report, one inference attempt, independent verification and reputation.");
    if(controlled){
      let failed=await create(80);
      failed=await step(failed);
      assert.equal(failed.state,"FAILED");assert.equal(failed.reputation.length,0);assert.equal(failed.report,null);
      assert.ok(failed.events.some(event=>event.kind==="provider_failure"&&event.reason==="provider_rate_limit"));
      let cancelled=await create(70);
      const inflight=step(cancelled);
      const path="/api/runs/"+cancelled.id;
      for(let i=0;i<30;i++){
        const current=await call(path);
        if(current.data.run?.liveAttempts===1){cancelled=current.data.run;break;}
        await new Promise(resolve=>setTimeout(resolve,75));
      }
      assert.equal(cancelled.liveAttempts,1);
      const duplicate=await call(path+"/step",{version:cancelled.version});
      assert.equal(duplicate.status,409);
      const stopped=await call(path+"/cancel",{});
      assert.equal(stopped.status,200);assert.equal(stopped.data.run?.state,"CANCELLED");
      const late=await inflight;
      assert.equal(late.state,"CANCELLED");assert.equal(late.report,null);assert.equal(late.reputation.length,0);
      assert.ok(!late.events.some(event=>event.kind==="inference_finished"));
      console.log("PASS: provider rate limit, concurrent lease denial and late response discarded after cancellation (controlled mock).");
    }
  } finally { if(cookie) await call("/api/session/logout",{}).catch(()=>undefined); }
}
main().catch(error=>{console.error(error instanceof Error?error.message:"Live smoke failed");process.exitCode=1;});
