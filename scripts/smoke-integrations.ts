import assert from "node:assert/strict";
import {loadEnvConfig} from "@next/env";
import {MCP_VERSION,mcpRequest} from "../src/domain/integrations";
loadEnvConfig(process.cwd(),true,{info:()=>undefined,error:()=>console.error("Check environment formatting.")});
const origin=process.env.APP_ORIGIN??"http://localhost:3000",accessCode=process.env.DEMO_ACCESS_CODE;
if(!accessCode)throw new Error("DEMO_ACCESS_CODE is required.");
if(process.env.MESHMIND_CONTROLLED_ACCOUNT_MOCK==="1"&&(process.env.SUPABASE_AUTH_URL!=="https://abcdefghijklmnopqrst.supabase.co"||process.env.SUPABASE_AUTH_SECRET_KEY!=="sb_secret_synthetic_test_only_123456789"||process.env.MESHMIND_API_URL!=="https://mesh-fixture.example/rows"||process.env.MESHMIND_MCP_URL!=="https://mesh-tools.example/mcp"||origin!=="http://127.0.0.1:3102"))throw new Error("Controlled provider tests require the isolated synthetic harness.");
async function call(path:string,method="GET",body?:object,cookie="",headers:Record<string,string>={}){
  const r=await fetch(origin+path,{method,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body?{"Content-Type":"application/json"}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json(),cookie:(r.headers.get("set-cookie")??"").split(";")[0]};
}
async function main(){
  const guests:string[]=[];
  try{
    assert.equal((await call("/api/integrations")).status,401);
    const guest=await call("/api/session","POST",{accessCode});assert.equal(guest.status,201);guests.push(guest.cookie);
    const a=guest.cookie;
    const status=await call("/api/integrations","GET",undefined,a);assert.equal(status.status,200);
    const f=await call("/api/integrations/fixture","GET",undefined,a);assert.equal(f.status,200);assert.equal(f.data.rows.length,8);
    const headers={"MCP-Protocol-Version":MCP_VERSION,"Mcp-Method":"tools/list"};
    const list=await call("/api/integrations/mcp","POST",mcpRequest("tools/list","test"),a,headers);
    assert.equal(list.status,200);assert.equal(list.data.result.tools[0].name,"get_synthetic_attendance");
    const input=mcpRequest("tools/call","test2");
    const output=await call("/api/integrations/mcp","POST",input,a,{...headers,"Mcp-Method":"tools/call"});
    assert.equal(output.status,200);assert.deepEqual(output.data.result.structuredContent.rows,f.data.rows);
    assert.equal((await call("/api/integrations/mcp","POST",input,a,{...headers,Origin:"https://wrong.invalid"})).status,403);
    assert.equal((await call("/api/integrations/mcp","POST",{...input,params:{...input.params,name:"arbitrary_tool"}},a,{...headers,"Mcp-Method":"tools/call"})).status,400);
    assert.equal((await call("/api/integrations","POST",{kind:"api",consent:true,url:"https://arbitrary.invalid"},a)).status,400);
    assert.equal((await call("/api/integrations","POST",{kind:"api",consent:false},a)).status,400);
    console.log("PASS: authenticated built-in REST + MCP list/call, origin gate, arbitrary tool/URL and missing-consent rejection.");
    if(process.env.MESHMIND_CONTROLLED_ACCOUNT_MOCK!=="1"){console.log("External providers not invoked by this smoke test.");return;}
    const api=await call("/api/integrations","POST",{kind:"api",consent:true},a);assert.equal(api.status,200);assert.equal(api.data.quality.total,1);
    const mcp=await call("/api/integrations","POST",{kind:"mcp",consent:true},a);assert.equal(mcp.status,200);assert.deepEqual(mcp.data.tools,["list_synthetic_files"]);
    const events=await call("/api/integrations","GET",undefined,a);assert.equal(events.data.events.length,2);
    for(let i=0;i<2;i++)assert.equal((await call("/api/integrations","POST",{kind:"api",consent:true},a)).status,200);
    assert.equal((await call("/api/integrations","POST",{kind:"api",consent:true},a)).status,429);
    const credentials={handle:"synthetic-test",password:"demo-test-only-password"};
    assert.equal((await call("/api/session/account","POST",{action:"signup",...credentials,accessCode:"wrong"})).status,403);
    const signup=await call("/api/session/account","POST",{action:"signup",...credentials,accessCode});assert.equal(signup.status,201);guests.push(signup.cookie);
    assert.doesNotMatch(JSON.stringify(signup.data),/token|password/);
    assert.equal((await call("/api/integrations","GET",undefined,signup.cookie)).data.events.length,0);
    const before=await call("/api/agents","GET",undefined,signup.cookie);assert.equal(before.status,200);
    const run=await call("/api/runs","POST",{},signup.cookie);assert.equal(run.status,201);
    const login=await call("/api/session/account","POST",{action:"login",...credentials});assert.equal(login.status,200);guests.push(login.cookie);
    assert.doesNotMatch(JSON.stringify(login.data),/never-return-this-token|password/);
    assert.notEqual(signup.cookie,login.cookie);
    assert.equal((await call("/api/agents","GET",undefined,signup.cookie)).status,401);
    const after=await call("/api/agents","GET",undefined,login.cookie);assert.deepEqual(after.data.agents,before.data.agents);
    assert.equal((await call("/api/runs/"+run.data.run.id,"GET",undefined,login.cookie)).status,200);
    assert.equal((await call("/api/runs/"+run.data.run.id,"GET",undefined,a)).status,404);
    assert.equal((await call("/api/session/account","POST",{action:"login",...credentials,password:"wrong-password-123"})).status,400);
    assert.equal((await call("/api/session/account","POST",{action:"login",...credentials},login.cookie)).status,409);
    assert.equal((await call("/api/runs/"+run.data.run.id+"/cancel","POST",{},login.cookie)).status,200);
    console.log("PASS: controlled remote API/MCP, session-scoped connection audit, synthetic account creation, login rotation, retained history, isolation and rejected credentials.");
  }finally{for(const cookie of guests)await call("/api/session/logout","POST",{},cookie).catch(()=>undefined);}
}
main().catch(error=>{console.error(error instanceof Error?error.message:"Integration test failed.");process.exitCode=1;});
