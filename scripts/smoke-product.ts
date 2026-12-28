import assert from "node:assert/strict";
const origin=process.env.APP_ORIGIN??"";
if(origin!=="http://127.0.0.1:3102"||process.env.SUPABASE_AUTH_URL!=="https://abcdefghijklmnopqrst.supabase.co"||process.env.GROQ_API_KEY!=="test-only-groq-key")throw new Error("Run only with the controlled local provider harness.");
const pass="Strong-product-password-123",email="operator@example.com";
async function call(path:string,method="GET",body?:object,cookie="",expected?:number){
  const r=await fetch(origin+path,{method,headers:{Origin:origin,...(body?{"Content-Type":"application/json"}:{}),...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await r.json();
  if(expected!==undefined)assert.equal(r.status,expected,path+": "+data.error);
  return {status:r.status,data,cookie:(r.headers.get("set-cookie")??"").split(";")[0]};
}
const rows=[{id:"S-001",attended:4,eligible:10},{id:"S-002",attended:8,eligible:10}];
async function main(){
  const signup=await call("/api/session/product","POST",{action:"signup",fullName:"Test Operator",email,password:pass},"",202);assert.equal(signup.data.pending,true);assert.equal(signup.cookie,"");
  const rejected=await call("/api/session/product","POST",{action:"signup",fullName:"Blocked User",email:"blocked@example.com",password:pass},"",400);assert.equal(rejected.data.error,"account_email_delivery_restricted");assert.equal(JSON.stringify(rejected.data).includes("private mock diagnostic"),false);
  await call("/api/session/product","POST",{action:"login",email:"unverified@example.com",password:pass},"",400);
  const login=await call("/api/session/product","POST",{action:"login",email,password:pass},"",200);const cookie=login.cookie;assert.ok(cookie);
  const session=await call("/api/session","GET",undefined,cookie,200);assert.equal(session.data.kind,"product");
  // Profile edit + avatar upload/remove + honest account delete gate
  const pPatch=await call("/api/profile","PATCH",{fullName:"Ada Operator"},cookie,200);
  assert.equal(pPatch.data.profile.fullName,"Ada Operator");
  const pngBytes=new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0]);
  const avForm=new FormData();avForm.append("file",new File([pngBytes],"avatar.png",{type:"image/png"}));
  const avRes=await fetch(origin+"/api/profile/avatar",{method:"POST",headers:{Origin:origin,Cookie:cookie},body:avForm});
  assert.equal(avRes.status,200);assert.match((await avRes.json()).profile.avatarData,/^data:image\/png;base64,/);
  await call("/api/profile/avatar","DELETE",undefined,cookie,200);
  await call("/api/account/delete","POST",{confirm:"DELETE"},cookie,503);
  // Stale cookie is automatically cleared on GET /api/session
  const staleRes=await fetch(origin+"/api/session",{headers:{Cookie:"meshmind_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}});
  assert.equal(staleRes.status,200);assert.match(staleRes.headers.get("set-cookie")??"",/Max-Age=0/i);
  await call("/api/runs","POST",{},cookie,400);
  await call("/api/runs","POST",{scenario:"bad-work"},cookie,403);
  const response=await call("/api/runs","POST",{sourceRows:rows,threshold:75,depth:"thorough"},cookie,201);
  let run=response.data.run;assert.equal(run.fixtureVersion,"customer-attendance-v1");assert.deepEqual(run.sourceRows,rows);
  for(let i=0;i<4;i++){const step=await call("/api/runs/"+run.id+"/step","POST",{version:run.version},cookie,200);run=step.data.run;}
  assert.equal(run.state,"COMPLETED");assert.equal(run.report.students,2);assert.equal(run.report.attended,12);assert.equal(run.report.eligible,20);assert.deepEqual(run.report.flaggedIds,["S-001"]);assert.equal(run.verification.pass,true);assert.equal(run.verification.checks.length,9);assert.equal(run.reputation.length,3);
  const other=await call("/api/session/product","POST",{action:"login",email:"other@example.com",password:pass},"",200);
  await call("/api/runs/"+run.id,"GET",undefined,other.cookie,404);
  await call("/api/session/reset","POST",{},cookie,403);
  const demo=await call("/api/session","POST",{accessCode:process.env.DEMO_ACCESS_CODE},"",201);
  await call("/api/runs","POST",{sourceRows:rows},demo.cookie,403);
  await call("/api/integrations/customer","POST",{kind:"api",url:"https://mesh-product.example/attendance",consent:true},demo.cookie,403);
  const reset=await call("/api/session/reset","POST",{},demo.cookie,200);assert.ok(reset.cookie);assert.notEqual(reset.cookie,demo.cookie);
  await call("/api/agents","GET",undefined,demo.cookie,401);
  assert.equal((await call("/api/runs","GET",undefined,reset.cookie,200)).data.runs.length,0);
  await call("/api/integrations/customer","POST",{kind:"api",url:"https://mesh-private.example/data",consent:true},cookie,400);
  const api=await call("/api/integrations/customer","POST",{kind:"api",url:"https://mesh-product.example/attendance",consent:true},cookie,200);assert.deepEqual(api.data.rows,rows);
  const mcp=await call("/api/integrations/customer","POST",{kind:"mcp",url:"https://mesh-mcp.example/mcp",consent:true},cookie,200);assert.equal(mcp.data.tools[0].canImport,true);assert.equal(mcp.data.tools[1].canImport,false);
  const imported=await call("/api/integrations/customer","POST",{kind:"mcp",url:"https://mesh-mcp.example/mcp",tool:"read_attendance",consent:true},cookie,200);assert.deepEqual(imported.data.rows,rows);
  const audio=await fetch(origin+"/api/voice",{method:"POST",headers:{Origin:origin,Cookie:cookie,"Content-Type":"audio/webm"},body:new Uint8Array([1,2,3])});assert.equal(audio.status,200);assert.match((await audio.json()).text,/eighty/);
  await call("/api/session/logout","POST",{},cookie,200);
  const relogin=await call("/api/session/product","POST",{action:"login",email,password:pass},"",200);
  assert.equal((await call("/api/runs","GET",undefined,relogin.cookie,200)).data.runs[0].id,run.id);await call("/api/agents","GET",undefined,cookie,401);
  for(const token of [relogin.cookie,other.cookie,reset.cookie])await call("/api/session/logout","POST",{},token,200);
  console.log("PASS: verified account boundary, customer snapshot and 9 independent checks, history and cross-account isolation, guest separation/reset, private DNS rejection, controlled REST/MCP import, controlled multilingual voice translation.");
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
