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
  if(url?.startsWith(origin)){
    const body=JSON.parse(options.body||"{}");
    if(url.includes("/signup")&&body.email==="blocked@example.com")return Response.json({error_code:"email_address_not_authorized",msg:"private mock diagnostic"},{status:400});
    if(url.includes("/signup"))return Response.json({id:"4e3e0d01-77c1-4e5d-9552-af74e7ec82e9",email:body.email}, {status:200});
    if(url.includes("grant_type=password")){
      if(body.password!=="Strong-product-password-123")return Response.json({error:"wrong"},{status:400});
      const hex=createHash("sha256").update(body.email).digest("hex");
      const id=hex.slice(0,8)+"-"+hex.slice(8,12)+"-4"+hex.slice(13,16)+"-9"+hex.slice(17,20)+"-"+hex.slice(20,32);
      return Response.json({user:{id,email:body.email,...(body.email.startsWith("unverified")?{}:{email_confirmed_at:"2026-12-28T00:00:00Z"})},access_token:"test-token"});
    }
    return Response.json({error:"unknown"},{status:404});
  }
  if(url==="https://api.groq.com/openai/v1/audio/translations")return Response.json({text:"Analyze attendance below eighty percent."});
  return originalFetch(input,options);
};
const oldResolve=dns.Resolver.prototype.resolve4;
dns.Resolver.prototype.resolve4=async function(host,...args){
  if(host==="mesh-private.example")return ["8.8.8.8","127.0.0.1"];
  if(host==="mesh-product.example"||host==="mesh-mcp.example")return ["8.8.8.8"];
  return oldResolve.call(this,host,...args);
};
const oldRequest=https.request;
https.request=function(url,options,callback){
  if(!(url instanceof URL)||!["mesh-product.example","mesh-mcp.example"].includes(url.hostname))return oldRequest.apply(this,arguments);
  const request=new EventEmitter();request.destroy=()=>{};
  request.end=(body)=>{
    options.lookup(url.hostname,{},(error,address,family)=>{
      if(error||address!=="8.8.8.8"||family!==4||options.rejectUnauthorized!==true||options.agent!==false){request.emit("error",new Error("pin failed"));return;}
      const rows=[{id:"S-001",attended:4,eligible:10},{id:"S-002",attended:8,eligible:10}];
      let result=rows;
      if(url.hostname==="mesh-mcp.example"){const wire=JSON.parse(body);result={jsonrpc:"2.0",id:wire.id,result:wire.method==="tools/list"?{tools:[{name:"read_attendance",inputSchema:{type:"object"},annotations:{readOnlyHint:true}},{name:"delete_data",inputSchema:{type:"object"}}]}:{structuredContent:{rows}}};}
      const response=new EventEmitter();response.statusCode=200;response.headers={"content-type":"application/json"};response.destroy=()=>{};
      setImmediate(()=>{callback(response);response.emit("data",Buffer.from(JSON.stringify(result)));response.emit("end");});
    });
  };
  return request;
};
syncBuiltinESMExports();
