import {describe,it,expect} from "vitest";
import {accountInput,accountSettings,syntheticEmail} from "../src/domain/account";
import {endpointSettings,mcpRequest,mcpInput,mcpToolList} from "../src/domain/integrations";
const active={MESHMIND_REMOTE_CONNECTORS_ENABLED:"true",MESHMIND_API_HOST:"example.com",MESHMIND_API_URL:"https://example.com/attendance"};
describe("synthetic accounts",()=>{
  it("rejects email, personal names, short passwords and unexpected fields",()=>{
    expect(accountInput.safeParse({action:"signup",handle:"real@example.com",password:"123456789012",accessCode:"test"}).success).toBe(false);
    expect(accountInput.safeParse({action:"login",handle:"operator",password:"short"}).success).toBe(false);
    expect(accountInput.safeParse({action:"login",handle:"operator",password:"test-password",userId:"spoof"}).success).toBe(false);
    expect(syntheticEmail("operator")).toBe("mesh-demo-operator@example.invalid");
  });
  it("requires explicit opt-in and a valid fixed Supabase project URL",()=>{
    expect(accountSettings({})).toBeNull();
    expect(accountSettings({MESHMIND_ACCOUNT_ENABLED:"true",SUPABASE_AUTH_URL:"https://evil.example",SUPABASE_AUTH_PUBLISHABLE_KEY:"sb_publishable_"+"x".repeat(25),SUPABASE_AUTH_SECRET_KEY:"sb_secret_"+"y".repeat(25)})).toBeNull();
  });
});
describe("integration boundaries",()=>{
  it("only accepts an operator-configured exact HTTPS host without URL credentials or query",()=>{
    expect(endpointSettings(active,"API")?.url).toBe(active.MESHMIND_API_URL);
    for(const url of ["http://example.com","https://attacker.example","https://example.com:8443","https://example.com?token=x","https://user@example.com","https://example.com/#fragment","https://127.0.0.1"]){
      expect(endpointSettings({...active,MESHMIND_API_URL:url},"API")).toBeNull();
    }
    expect(endpointSettings({...active,MESHMIND_REMOTE_CONNECTORS_ENABLED:"false"},"API")).toBeNull();
  });
  it("permits only explicit built-in MCP tool and no arguments",()=>{
    const request=mcpRequest("tools/call","test");expect(mcpInput.safeParse(request).success).toBe(true);
    expect(mcpInput.safeParse({...request,params:{...request.params,name:"delete_file"}}).success).toBe(false);
    expect(mcpInput.safeParse({...request,params:{...request.params,arguments:{url:"https://example.com"}}}).success).toBe(false);
    expect(mcpToolList.safeParse({jsonrpc:"2.0",id:"test",result:{tools:[{name:"<script>"}]}}).success).toBe(false);
  });
});
