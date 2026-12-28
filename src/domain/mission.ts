import { z } from "zod";
import { datasetSchema } from "./attendance";

export const scenarioSchema = z.enum(["normal", "impersonation", "fake-reviews", "bad-work"]);
export type Scenario = z.infer<typeof scenarioSchema>;
export const missionInputSchema = z.object({
  scenario: scenarioSchema.default("normal"),
  mode: z.enum(["fixture", "live"]).default("fixture"),
  threshold: z.number().int().min(1).max(100).default(75),
  depth: z.enum(["standard","thorough"]).default("standard"),
  sourceRows: datasetSchema.optional(),
  externalConsent: z.literal(true).optional(),
}).strict().refine(input => input.mode === "fixture" || input.scenario === "normal", "Attacks must use isolated fixture mode").refine(input => !input.sourceRows || input.scenario === "normal", "Customer data cannot be used in security attacks").refine(input => !input.sourceRows || input.mode !== "live" || input.externalConsent === true, "Live processing requires consent");
export type MissionInput = z.infer<typeof missionInputSchema>;
export const scenarioLabels: Record<Scenario, string> = {
  normal: "Attendance mission", impersonation: "Identity impersonation & replay",
  "fake-reviews": "Fake reputation reviews", "bad-work": "Incorrect signed report",
};
export const scenarioDescriptions: Record<Exclude<Scenario, "normal">, string> = {
  impersonation: "A synthetic identity signs as the selected analyst, then resends a genuine envelope. Both unauthorized effects must be blocked.",
  "fake-reviews": "Two synthetic identities attempt to give the selected analyst five-star ratings without verified shared work.",
  "bad-work": "The eligible analyst signs deliberately incorrect attendance counts. Independent verification must reject the report.",
};
export type AttackEvidence = { scenario: Exclude<Scenario, "normal">; passed: boolean; scores: { agentId: string; name: string; before: number; after: number }[]; checks: { label: string; pass: boolean }[] };
export const attackEvidenceSchema = z.object({ scenario: scenarioSchema.exclude(["normal"]), passed: z.boolean(), scores: z.array(z.object({agentId: z.string(), name: z.string(), before: z.number(), after: z.number()})), checks: z.array(z.object({label: z.string(), pass: z.boolean()})) });

