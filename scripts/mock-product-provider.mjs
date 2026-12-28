import {createHash} from "node:crypto";
import {EventEmitter} from "node:events";
import {syncBuiltinESMExports} from "node:module";
import dns from "node:dns/promises";
import https from "node:https";
if(process.env.APP_ORIGIN!=="http://127.0.0.1:3102"||process.env.SUPABASE_AUTH_URL!=="https://abcdefghijklmnopqrst.supabase.co"||process.env.GROQ_API_KEY!=="test-only-groq-key")throw new Error("Mock is limited to isolated test instance");
const originalFetch=global.fetch;
const origin=process.env.SUPABASE_AUTH_URL+"/auth/v1/";
global.fetch=async function(input,options){
  const url=typeof input==="string"?input:input.url||input.href;
  const method=(options?.method||"GET").toUpperCase();
  if(url?.startsWith(origin)){
    const body=options?.body?JSON.parse(options.body):{};
    if(url.includes("/signup")&&body.email==="blocked@example.com")return Response.json({error_code:"email_address_not_authorized",msg:"private mock diagnostic"},{status:400});
    if(url.includes("/signup"))return Response.json({id:"4e3e0d01-77c1-4e5d-9552-af74e7ec82e9",email:body.email}, {status:200});
    if(url.includes("/recover"))return Response.json({});
    if(url.includes("/resend"))return Response.json({});
    if(url.includes("/user")&&method==="PUT")return Response.json({id:"4e3e0d01-77c1-4e5d-9552-af74e7ec82e9",email:body.email||"operator@example.com",email_confirmed_at:"2026-12-28T00:00:00Z"});
    if(url.includes("grant_type=password")){
      if(body.password!=="Strong-product-password-123")return Response.json({error:"wrong"},{status:400});
      const hex=createHash("sha256").update(body.email).digest("hex");
      const id=hex.slice(0,8)+"-"+hex.slice(8,12)+"-4"+hex.slice(13,16)+"-9"+hex.slice(17,20)+"-"+hex.slice(20,32);
      return Response.json({user:{id,email:body.email,...(body.email.startsWith("unverified")?{}:{email_confirmed_at:"2026-12-28T00:00:00Z"}),user_metadata:{full_name:"Test Operator"}},access_token:"test-token"});
    }
    return Response.json({error:"unknown"},{status:404});
  }
  if(url==="https://api.groq.com/openai/v1/audio/translations")return Response.json({text:"Analyze attendance below eighty percent."});
  if(url==="https://api.groq.com/openai/v1/chat/completions"){
    return Response.json({
      id:"chatcmpl-mock-1",
      model:"openai/gpt-oss-20b",
      choices:[{
        index:0,
        finish_reason:"stop",
        message:{
          role:"assistant",
          content:JSON.stringify({
            summary:"Mocked Groq synthesis based on authorized connector snapshot.",
            highlights:["Verified connected source snapshot read successfully."],
          }),
        },
      }],
      usage:{prompt_tokens:42,completion_tokens:18,total_tokens:60},
    });
  }
  return originalFetch(input,options);
};
const MOCK_HOSTS=new Set([
  "mesh-product.example",
  "mesh-mcp.example",
  "api.github.com",
  "api.notion.com",
  "slack.com",
  "www.googleapis.com",
  "gmail.googleapis.com",
]);
const oldResolve=dns.Resolver.prototype.resolve4;
dns.Resolver.prototype.resolve4=async function(host,...args){
  if(host==="mesh-private.example")return ["8.8.8.8","127.0.0.1"];
  if(MOCK_HOSTS.has(host))return ["8.8.8.8"];
  return oldResolve.call(this,host,...args);
};
const oldRequest=https.request;
https.request=function(url,options,callback){
  const u=url instanceof URL?url:(typeof url==="string"?new URL(url):null);
  if(!u||!MOCK_HOSTS.has(u.hostname))return oldRequest.apply(this,arguments);
  const request=new EventEmitter();
  const chunks=[];
  request.destroy=()=>{};
  request.write=(chunk)=>{chunks.push(Buffer.isBuffer(chunk)?chunk:Buffer.from(String(chunk)));};
  request.end=(body)=>{
    if(body)chunks.push(Buffer.isBuffer(body)?body:Buffer.from(String(body)));
    const payload=Buffer.concat(chunks).toString("utf8");
    options.lookup(u.hostname,{},(error,address,family)=>{
      if(error||address!=="8.8.8.8"||family!==4||options.rejectUnauthorized!==true||options.agent!==false){request.emit("error",new Error("pin failed"));return;}
      const authHdr=String(options.headers?.Authorization||options.headers?.authorization||"");
      let statusCode=200;
      let result={};
      if(u.hostname==="mesh-product.example"){
        result=[{id:"S-001",attended:4,eligible:10},{id:"S-002",attended:8,eligible:10}];
      }else if(u.hostname==="mesh-mcp.example"){
        const wire=JSON.parse(payload||"{}");
        if(wire.method==="initialize")result={jsonrpc:"2.0",id:wire.id,result:{protocolVersion:"2025-03-26",capabilities:{tools:{},resources:{},prompts:{}},serverInfo:{name:"mock-mcp",version:"1.0.0"}}};
        else if(wire.method==="notifications/initialized"){statusCode=202;result=null;}
        else if(wire.method==="tools/list")result={jsonrpc:"2.0",id:wire.id,result:{tools:[{name:"read_attendance",description:"Read synthetic metrics",inputSchema:{type:"object"},annotations:{readOnlyHint:true}},{name:"delete_data",description:"Mutate data",inputSchema:{type:"object"}}]}};
        else if(wire.method==="resources/list")result={jsonrpc:"2.0",id:wire.id,result:{resources:[]}};
        else if(wire.method==="prompts/list")result={jsonrpc:"2.0",id:wire.id,result:{prompts:[]}};
        else result={jsonrpc:"2.0",id:wire.id,result:{content:[{type:"text",text:"MCP tool output: verified metrics count=2"}],structuredContent:{rows:[{id:"S-001",attended:4,eligible:10},{id:"S-002",attended:8,eligible:10}]}}};
      }else if(u.hostname==="api.github.com"){
        if(u.pathname.startsWith("/user/repos"))result=[{full_name:"acme/mesh-spec",description:"Trust-first AI agent specification",stargazers_count:14,open_issues_count:2}];
        else if(u.pathname.endsWith("/readme"))result={encoding:"base64",content:Buffer.from("# Mesh Spec\nAgents collaborate with signed Ed25519 handoffs.").toString("base64")};
        else if(u.pathname.endsWith("/issues"))result=[{number:7,title:"Add retry backoff tests",state:"open"}];
      }else if(u.hostname==="api.notion.com"){
        if(u.pathname==="/v1/search")result={results:[{id:"12345678-1234-1234-1234-1234567890ab",object:"page",properties:{title:{title:[{plain_text:"Q4 Product Roadmap"}]}}}]};
        else result={results:[{type:"paragraph",paragraph:{rich_text:[{plain_text:"Milestone: ship connector catalog."}]}}]};
      }else if(u.hostname==="slack.com"){
        if(authHdr.includes("bad-token"))result={ok:false,error:"invalid_auth"};
        else if(u.pathname==="/api/conversations.list")result={ok:true,channels:[{id:"C01234567",name:"engineering",num_members:12}]};
        else result={ok:true,messages:[{text:"Release gate passed on staging.",ts:"1735300000.000100"}]};
      }
      const response=new EventEmitter();
      response.statusCode=statusCode;
      response.headers={"content-type":"application/json"};
      response.destroy=()=>{};
      setImmediate(()=>{
        callback(response);
        if(result!==null)response.emit("data",Buffer.from(JSON.stringify(result)));
        response.emit("end");
      });
    });
  };
  return request;
};
syncBuiltinESMExports();
