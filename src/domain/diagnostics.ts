// Never expose raw database errors, query text, credentials, emails or provider bodies.
const dbCodes = new Set(["P1001","P1002","P1008","P1017","P2024","P2028","P2034","P2010","P2002","P2003","P2004","P2021","P2022","08001","08003","08006","57P01","57P03","53300","57014","23502","23505","23514","42P01","42703","ECONNREFUSED","ECONNRESET","ETIMEDOUT","EAI_AGAIN","ENOTFOUND"]);
const connectionCodes = new Set(["P1001","P1002","P1008","P1017","P2024","08001","08003","08006","57P01","57P03","53300","57014","ECONNREFUSED","ECONNRESET","ETIMEDOUT","EAI_AGAIN","ENOTFOUND"]);
export function storageDiagnostic(error:unknown){
  const stack:unknown[]=[error], seen=new Set<unknown>(), codes=new Set<string>();
  let timeout=false;
  while(stack.length&&seen.size<20){
    const value=stack.shift();
    if(!value||typeof value!=="object"||seen.has(value))continue;
    seen.add(value);
    const e=value as Record<string,unknown>;
    for(const code of [e.code,e.originalCode,e.sqlState])if(typeof code==="string"&&dbCodes.has(code))codes.add(code);
    if(typeof e.message==="string"&&/timeout|timed out|connection terminated|connection refused|pool.*exhausted/i.test(e.message))timeout=true;
    for(const key of ["cause","meta","driverAdapterError","originalError"])if(e[key]&&typeof e[key]==="object")stack.push(e[key]);
  }
  return {codes:[...codes],connection:timeout||[...codes].some(code=>connectionCodes.has(code)),timeout};
}
export function authRejection(status:number,body:unknown){
  const code=body&&typeof body==="object"?(body as Record<string,unknown>).error_code??(body as Record<string,unknown>).code:undefined;
  if(code==="over_email_send_rate_limit"||code==="over_request_rate_limit"||status===429)return {status:429,code:"account_quota_reached"};
  if(code==="email_address_not_authorized"||code==="email_address_not_allowed")return {status:400,code:"account_email_delivery_restricted"};
  if(code==="email_not_confirmed")return {status:400,code:"account_email_unconfirmed"};
  if(code==="signup_disabled")return {status:503,code:"account_signup_disabled"};
  if(code==="weak_password")return {status:400,code:"account_password_rejected"};
  if(code==="unexpected_failure"||status>=500)return {status:503,code:"account_provider_unavailable"};
  return {status:400,code:"account_credentials_rejected"};
}
