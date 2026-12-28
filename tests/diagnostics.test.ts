import { describe, expect, it } from "vitest";
import {authRejection,storageDiagnostic} from "../src/domain/diagnostics";
describe("redacted auth diagnostics",()=>{
  it("identifies nested pool timeout codes without returning raw error text",()=>{
    const error={code:"P2010",message:"postgresql://secret",meta:{driverAdapterError:{cause:{originalCode:"08006",message:"Connection timed out: secret"}}}};
    expect(storageDiagnostic(error)).toEqual({codes:["P2010","08006"],connection:true,timeout:true});
    expect(storageDiagnostic({code:"password-not-a-code",message:"sensitive text"})).toEqual({codes:[],connection:false,timeout:false});
  });
  it("maps documented provider issues but keeps arbitrary messages private",()=>{
    expect(authRejection(400,{error_code:"email_address_not_authorized",msg:"secret"})).toEqual({status:400,code:"account_email_delivery_restricted"});
    expect(authRejection(400,{error_code:"email_not_confirmed"}).code).toBe("account_email_unconfirmed");
    expect(authRejection(429,{}).status).toBe(429);
    expect(authRejection(500,{}).code).toBe("account_provider_unavailable");
    expect(authRejection(400,{error_code:"arbitrary",msg:"secret"}).code).toBe("account_credentials_rejected");
  });
});
