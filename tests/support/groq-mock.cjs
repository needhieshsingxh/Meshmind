// Disposable test harness only; never loaded by production or by default.
if(process.env.MESHMIND_CONTROLLED_MOCK!=="1" || process.env.GROQ_API_KEY!=="synthetic-mock-provider") throw new Error("Mock transport requires explicit synthetic test settings");
const realFetch=globalThis.fetch;
globalThis.fetch=async function(url,init){
  const target=typeof url==="string"?url:url instanceof URL?url.href:url.url;
  if(target!=="https://api.groq.com/openai/v1/chat/completions") return realFetch.call(this,url,init);
  const body=JSON.parse(init.body);
  const {rows,threshold}=JSON.parse(body.messages[1].content);
  if(threshold===80)return new Response("",{status:429});
  if(threshold===70)await new Promise(resolve=>setTimeout(resolve,2500));
  const report={threshold,students:rows.length,attended:rows.reduce((n,r)=>n+r.attended,0),eligible:rows.reduce((n,r)=>n+r.eligible,0),flaggedIds:rows.filter(r=>r.eligible>0&&r.attended*100<threshold*r.eligible).map(r=>r.id).sort(),unknownIds:rows.filter(r=>!r.eligible).map(r=>r.id).sort()};
  return new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:JSON.stringify(report)}}]}),{status:200,headers:{"Content-Type":"application/json"}});
}
