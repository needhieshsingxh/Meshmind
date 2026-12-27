import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { accountInput,accountSettings,syntheticEmail } from "@/domain/account";
import { constantTimeCode,newToken } from "@/domain/session-security";
import { ApiError,requireBackendConfig } from "./config";
import { db } from "./db";
import { createGuest } from "./sessions";
type Settings=NonNullable<ReturnType<typeof accountSettings>>;
export const accountsAvailable=()=>!!accountSettings(process.env);
async function provider(config:Settings,path:string,key:string,method:"POST"|"DELETE",body?:object) {
  try{
    const res=await fetch(config.url+"/auth/v1/"+path,{method,headers:{apikey:key,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
    if(!res.ok){await res.body?.cancel();throw new ApiError(res.status===429?429:400,res.status===429?"account_quota_reached":"account_credentials_rejected");}
    if(method==="DELETE"){await res.body?.cancel();return null;}
    const reader=res.body?.getReader();if(!reader)throw new Error("empty response");
    let size=0;const chunks:Uint8Array[]=[];
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();throw new Error("large response");}chunks.push(value);}}
    finally{reader.releaseLock();}
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  }catch(err){if(err instanceof ApiError)throw err;throw new ApiError(503,"account_provider_unavailable");}
}
async function reserve(scope:string,max:number){
  const now=new Date(Math.floor(Date.now()/3600000)*3600000);
  const rows=await db().$queryRaw<{counter:number}[]>`INSERT INTO "meshmind"."QuotaWindow" ("scope","windowAt","counter") VALUES (${scope},${now},1) ON CONFLICT ("scope","windowAt") DO UPDATE SET "counter"="QuotaWindow"."counter"+1 WHERE "QuotaWindow"."counter"<${max} RETURNING "counter"`;
  if(!rows.length)throw new ApiError(429,"account_quota_reached");
}
const userId=z.object({id:z.uuid()});
export async function accountSession(input:z.infer<typeof accountInput>){
  const backend=requireBackendConfig(),config=accountSettings(process.env);
  if(!config)throw new ApiError(503,"account_not_enabled");
  const email=syntheticEmail(input.handle);
  if(input.action==="signup"){
    if(!constantTimeCode(input.accessCode,backend.accessCode))throw new ApiError(403,"invalid_access_code");
    await reserve("account-signup",5);
    const user=userId.safeParse(await provider(config,"admin/users",config.secret,"POST",{email,password:input.password,email_confirm:true}));
    if(!user.success)throw new ApiError(503,"account_provider_unavailable");
    try{return await createGuest(input.accessCode,{authUserId:user.data.id,handle:input.handle});}
    catch(err){try{await provider(config,"admin/users/"+user.data.id,config.secret,"DELETE");}catch{console.warn("Meshmind: synthetic account rollback requires administrator review");}throw err;}
  }
  await reserve("account-login",30);
  await reserve("login-"+createHash("sha256").update(input.handle).digest("hex").slice(0,48),5);
  const parsed=z.object({user:userId}).safeParse(await provider(config,"token?grant_type=password",config.publishable,"POST",{email,password:input.password}));
  if(!parsed.success)throw new ApiError(403,"account_credentials_rejected");
  const account=await db().demoAccount.findUnique({where:{authUserId:parsed.data.user.id},select:{handle:true,sessionId:true}});
  if(!account||account.handle!==input.handle)throw new ApiError(403,"account_credentials_rejected");
  const {token,hash}=newToken(),expiresAt=new Date(Date.now()+8*3600000);
  await db().demoSession.update({where:{id:account.sessionId},data:{tokenHash:hash,expiresAt}});
  return {token,expiresAt};
}
