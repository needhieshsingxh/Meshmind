import {describe,expect,it} from "vitest";
import {publicEndpoint,publicIPv4,connectorRows,listImportTools,mcpImportRows,connectorInput} from "../src/domain/customer-connectors";
import {voiceConfig,voiceMediaType,translateVoice} from "../src/domain/voice";
const rows=[{id:"S-001",attended:4,eligible:10}];
describe("customer connector safety",()=>{
  it("rejects private/reserved/ambiguous endpoints and IPv4 representations",()=>{
    for(const url of ["http://example.com","https://127.1","https://2130706433","https://[::1]","https://169.254.169.254","https://foo.internal","https://a.local","https://user:pass@example.com","https://example.com:8443","https://example.com?secret=x","https://example.com/#x"])expect(publicEndpoint(url)).toBeNull();
    expect(publicEndpoint("https://api.example.com/attendance")).not.toBeNull();
    for(const ip of ["0.0.0.0","10.1.2.3","127.0.0.1","100.100.100.200","169.254.169.254","172.16.1.1","192.168.1.1","192.0.0.1","198.18.1.1","198.51.100.1","203.0.113.1","224.0.0.1","255.255.255.255","::1","010.0.0.1"])expect(publicIPv4(ip)).toBe(false);
    expect(publicIPv4("8.8.8.8")).toBe(true);
  });
  it("requires consent and refuses REST tool names",()=>{
    expect(connectorInput.safeParse({kind:"api",url:"https://api.example.com",consent:false}).success).toBe(false);
    expect(connectorInput.safeParse({kind:"api",url:"https://api.example.com",tool:"x",consent:true}).success).toBe(false);
  });
  it("only enables declared read-only no-required-argument MCP imports",()=>{
    const names=[{name:"attendance",inputSchema:{type:"object"},annotations:{readOnlyHint:true}},{name:"delete",inputSchema:{type:"object"}},{name:"required",inputSchema:{type:"object",required:["id"]},annotations:{readOnlyHint:true}}];
    expect(listImportTools({jsonrpc:"2.0",id:"x",result:{tools:names}},"x").tools.map(t=>t.canImport)).toEqual([true,false,false]);
    expect(()=>listImportTools({jsonrpc:"2.0",id:"spoof",result:{tools:names}},"x")).toThrow();
    expect(connectorRows({rows})).toEqual(rows);
    expect(mcpImportRows({jsonrpc:"2.0",id:"x",result:{structuredContent:{rows}}},"x")).toEqual(rows);
    expect(()=>mcpImportRows({jsonrpc:"2.0",id:"x",result:{isError:true,structuredContent:{rows}}},"x")).toThrow();
    expect(()=>connectorRows([{id:"real name",attended:1,eligible:2}])).toThrow();
  });
});
describe("voice translation",()=>{
  it("uses a fixed translation endpoint, auto language detection and bounded text",async()=>{
    const mock:typeof fetch=async(url,options)=>{
      expect(url).toBe("https://api.groq.com/openai/v1/audio/translations");
      expect(options?.redirect).toBe("error");
      const data=options?.body as FormData; expect(data.get("model")).toBe("whisper-large-v3");expect(data.has("language")).toBe(false);
      return Response.json({text:"Analyze attendance below seventy five percent."});
    };
    expect(await translateVoice({apiKey:"dummy"},new Uint8Array([1,2,3]),"audio/webm",mock)).toContain("attendance");
    expect(voiceMediaType("image/png")).toBeNull();
    expect(voiceConfig({GROQ_API_KEY:"key",GROQ_VOICE_ENABLED:"false"})).toBeNull();
    expect(voiceConfig({GROQ_API_KEY:"key"})).not.toBeNull();
    await expect(translateVoice({apiKey:"dummy"},new Uint8Array(2_000_001),"audio/webm",mock)).rejects.toThrow();
  });
});
