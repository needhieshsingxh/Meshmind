import { z } from "zod";
export const accountHandle = z.string().min(3).max(24).regex(/^[a-z][a-z0-9-]*$/);
const password=z.string().min(12).max(128);
export const accountInput=z.discriminatedUnion("action",[
  z.object({action:z.literal("signup"),handle:accountHandle,password,accessCode:z.string().min(1).max(256)}).strict(),
  z.object({action:z.literal("login"),handle:accountHandle,password}).strict()
]);
export function syntheticEmail(handle:string){return "mesh-demo-"+accountHandle.parse(handle)+"@example.invalid";}
export function accountSettings(env:Record<string,string|undefined>){
  if(env.MESHMIND_ACCOUNT_ENABLED!=="true")return null;
  const url=env.SUPABASE_AUTH_URL??"",publishable=env.SUPABASE_AUTH_PUBLISHABLE_KEY??"",secret=env.SUPABASE_AUTH_SECRET_KEY??"";
  if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(publishable)||!/^sb_secret_[A-Za-z0-9_-]{20,}$/.test(secret))return null;
  return {url,publishable,secret};
}
