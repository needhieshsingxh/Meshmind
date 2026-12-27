import { describe, expect, it, vi } from "vitest";
import { liveConfig, requestGroqReport } from "../src/domain/groq-client";
import { analyzeAttendance } from "../src/domain/attendance";
import { attendanceFixture } from "../src/fixtures/attendance";
const config = { apiKey:"synthetic-key", model: "openai/gpt-oss-20b" as const };
const report = analyzeAttendance(attendanceFixture);
const wire = (content: unknown, finish = "stop") => new Response(JSON.stringify({choices:[{finish_reason:finish,message:{content:JSON.stringify(content)}}]}));

describe("bounded Groq transport", () => {
  it("requires explicit opt-in and a supported model", () => {
    expect(liveConfig({GROQ_API_KEY:"synthetic"})).toBeNull();
    expect(liveConfig({GROQ_LIVE_ENABLED:"true",GROQ_API_KEY:"synthetic",GROQ_MODEL:"not-allowed"})).toBeNull();
    expect(liveConfig({GROQ_LIVE_ENABLED:"true",GROQ_API_KEY:"synthetic"})?.model).toBe("openai/gpt-oss-20b");
  });
  it("uses fixed endpoint and structured output with no tools", async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
      expect(init?.redirect).toBe("error");
      const body = JSON.parse(String(init?.body));
      expect(body.max_completion_tokens).toBe(1200);
      expect(body.response_format.json_schema.strict).toBe(true);
      expect(body.tools).toBeUndefined();
      return wire(report);
    });
    expect(await requestGroqReport(config, attendanceFixture, 75, fetcher)).toMatchObject({ok:true, report});
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("does not substitute a fixture when provider fails", async () => {
    for (const [status,reason] of [[429,"provider_rate_limit"],[500,"provider_unavailable"]] as const) {
      expect(await requestGroqReport(config,attendanceFixture,75,async()=>new Response("",{status}))).toEqual({ok:false,reason});
    }
    expect(await requestGroqReport(config,attendanceFixture,75,async()=>{throw new Error("synthetic");})).toEqual({ok:false,reason:"provider_unavailable"});
  });
  it("rejects invalid, unfinished and oversized output", async () => {
    for (const response of [wire({text:"arbitrary"}),wire(report,"length"), new Response("a".repeat(65_000))]) {
      expect(await requestGroqReport(config,attendanceFixture,75,async()=>response)).toEqual({ok:false,reason:"invalid_provider_output"});
    }
  });
  it("leaves semantic errors to independent verification rather than correcting model output", async () => {
    const incorrect = {...report,eligible:report.eligible+7};
    expect(await requestGroqReport(config,attendanceFixture,75,async()=>wire(incorrect))).toMatchObject({ok:true,report:incorrect});
  });
});
