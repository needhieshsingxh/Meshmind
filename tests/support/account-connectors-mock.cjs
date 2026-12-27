// Test harness only. Never use on a live project.
if(process.env.MESHMIND_CONTROLLED_ACCOUNT_MOCK!=="1"||process.env.SUPABASE_AUTH_URL!=="https://abcdefghijklmnopqrst.supabase.co"||process.env.SUPABASE_AUTH_SECRET_KEY!=="sb_secret_synthetic_test_only_123456789"||process.env.MESHMIND_API_URL!=="https://mesh-fixture.example/rows"||process.env.MESHMIND_MCP_URL!=="https://mesh-tools.example/mcp")throw new Error("Explicit synthetic provider fixture required");
const realFetch=globalThis.fetch,users=new Map();
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
globalThis.fetch=async function(url,init){
  const target=typeof url==="string"?url:url instanceof URL?url.href:url.url;
  if(target.startsWith(process.env.SUPABASE_AUTH_URL+"/auth/v1/")){
    const body=init.body?JSON.parse(init.body):{},key=init.headers.apikey;
    if(target.endsWith("/admin/users")&&key===process.env.SUPABASE_AUTH_SECRET_KEY&&init.method==="POST"){
      if(!body.email.endsWith("@example.invalid")||users.has(body.email)||!body.email_confirm)return reply({},400);
      const user={id:globalThis.crypto.randomUUID(),email:body.email,password:body.password};users.set(body.email,user);return reply({id:user.id,email:user.email});
    }
    if(target.includes("/admin/users/")&&key===process.env.SUPABASE_AUTH_SECRET_KEY&&init.method==="DELETE"){for(const [email,user] of users)if(target.endsWith(user.id))users.delete(email);return reply({});}
    if(target.endsWith("token?grant_type=password")&&key===process.env.SUPABASE_AUTH_PUBLISHABLE_KEY){const user=users.get(body.email);return user&&user.password===body.password?reply({user:{id:user.id},access_token:"never-return-this-token"}):reply({},400);}
    return reply({},403);
  }
  if(target===process.env.MESHMIND_API_URL)return reply([{id:"S-001",attended:3,eligible:4}]);
  if(target===process.env.MESHMIND_MCP_URL){const request=JSON.parse(init.body);if(request.method!=="tools/list"||init.headers["Mcp-Method"]!=="tools/list")return reply({},400);return new Response("data: "+JSON.stringify({jsonrpc:"2.0",id:request.id,result:{tools:[{name:"list_synthetic_files"}]}})+"\n\n",{headers:{"Content-Type":"text/event-stream"}});}
  return realFetch.call(this,url,init);
};
