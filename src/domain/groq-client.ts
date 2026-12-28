import { z } from "zod";
import { reportSchema, type AttendanceReport, type AttendanceRow } from "./attendance";

const supportedModels = ["openai/gpt-oss-20b", "openai/gpt-oss-120b"] as const;
export type GroqModel = typeof supportedModels[number];
export type LiveConfig = { apiKey: string; model: GroqModel };
export function liveConfig(env: Record<string, string | undefined>): LiveConfig | null {
  if (env.GROQ_LIVE_ENABLED !== "true" || !env.GROQ_API_KEY?.trim()) return null;
  const model = supportedModels.find(item => item === (env.GROQ_MODEL || supportedModels[0]));
  return model ? { apiKey: env.GROQ_API_KEY, model } : null;
}
export type LiveFailure = "provider_timeout" | "provider_rate_limit" | "provider_unavailable" | "invalid_provider_output";
export type LiveResult = { ok: true; report: AttendanceReport; model: GroqModel; durationMs: number } | { ok: false; reason: LiveFailure };
const responseSchema = z.object({
  choices: z.array(z.object({ finish_reason: z.literal("stop"), message: z.object({ content: z.string().max(12_000) }) })).length(1),
});
const outputSchema = {
  type: "object", additionalProperties: false,
  properties: {
    threshold: { type: "integer" }, students: { type: "integer" }, attended: { type: "integer" }, eligible: { type: "integer" },
    flaggedIds: { type: "array", items: { type: "string" } }, unknownIds: { type: "array", items: { type: "string" } },
  },
  required: ["threshold", "students", "attended", "eligible", "flaggedIds", "unknownIds"],
};
async function boundedBody(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("empty");
  let size = 0;
  const decoder = new TextDecoder();
  let content = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return content + decoder.decode();
      size += value.byteLength;
      if (size > 64_000) { await reader.cancel(); throw new Error("oversize"); }
      content += decoder.decode(value, {stream: true});
    }
  } finally { reader.releaseLock(); }
}

// Never import this module from a Client Component. Only validated pseudonymous rows and a bounded
// integer threshold enter the fixed provider endpoint; no user prompts, tools or URLs.
export async function requestGroqReport(config: LiveConfig, rows: readonly AttendanceRow[], threshold: number, fetcher: typeof fetch = fetch): Promise<LiveResult> {
  const started = Date.now();
  const signal = AbortSignal.timeout(15_000);
  let response: Response;
  try {
    response = await fetcher("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST", redirect: "error", cache: "no-store", signal,
      headers: { Authorization: "Bearer " + config.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model, temperature: 0, max_completion_tokens: 1200, reasoning_effort: "low",
        response_format: { type: "json_schema", json_schema: { name: "attendance_report", strict: true, schema: outputSchema } },
        messages: [
          { role: "system", content: "You are a bounded attendance analyst. Compute the report from the provided pseudonymous attendance row array. Sum attended and eligible days. Flag IDs with nonzero eligibility and percentage strictly below threshold; classify zero eligibility as unknown. Sort IDs. Return only the requested JSON fields. No tools or external actions." },
          { role: "user", content: JSON.stringify({ threshold, rows }) },
        ],
      }),
    });
  } catch { return { ok: false, reason: signal.aborted ? "provider_timeout" : "provider_unavailable" }; }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return { ok: false, reason: response.status === 429 ? "provider_rate_limit" : "provider_unavailable" };
  }
  try {
    const wire = responseSchema.parse(JSON.parse(await boundedBody(response)));
    const report = reportSchema.parse(JSON.parse(wire.choices[0].message.content));
    return { ok: true, report, model: config.model, durationMs: Math.min(60_000, Date.now() - started) };
  } catch { return { ok: false, reason: signal.aborted ? "provider_timeout" : "invalid_provider_output" }; }
}

