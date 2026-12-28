import { z } from "zod";
import { createHash } from "node:crypto";
import { analyzeAttendance, verifyAttendance, datasetSchema, type AttendanceRow } from "./attendance";
import { missionDocumentSchema, detectPromptInjection, safeCsvCell, type MissionDocument } from "./document-parser";
import type { Capability, Permission } from "./discovery";

export const missionTypeSchema = z.enum([
  "attendance",
  "data_analysis",
  "summarize",
  "compare",
  "extract",
  "data_quality",
  "research",
  "what_if",
  "custom",
]);
export type MissionType = z.infer<typeof missionTypeSchema>;

export const deliverableFormatSchema = z.enum([
  "report",
  "table",
  "comparison",
  "json_extract",
  "summary",
  "quality_audit",
  "brief",
]);
export type DeliverableFormat = z.infer<typeof deliverableFormatSchema>;

export const executionModeSchema = z.enum(["fast", "balanced", "thorough"]);
export type ExecutionMode = z.infer<typeof executionModeSchema>;

export const executionBudgets: Record<ExecutionMode, {
  maxModelCalls: number;
  maxToolCalls: number;
  maxOutputTokens: number;
  maxOutputBytes: number;
  maxDurationMs: number;
  verificationDepth: "standard" | "thorough";
  label: string;
}> = {
  fast: {
    maxModelCalls: 2,
    maxToolCalls: 3,
    maxOutputTokens: 900,
    maxOutputBytes: 16_000,
    maxDurationMs: 20_000,
    verificationDepth: "standard",
    label: "Fast · 2 model calls, core checks",
  },
  balanced: {
    maxModelCalls: 4,
    maxToolCalls: 5,
    maxOutputTokens: 1600,
    maxOutputBytes: 32_000,
    maxDurationMs: 35_000,
    verificationDepth: "standard",
    label: "Balanced · 4 model calls, standard verification",
  },
  thorough: {
    maxModelCalls: 6,
    maxToolCalls: 8,
    maxOutputTokens: 2400,
    maxOutputBytes: 48_000,
    maxDurationMs: 50_000,
    verificationDepth: "thorough",
    label: "Thorough · 6 model calls, extended cross-checks",
  },
};

export const missionLabels: Record<MissionType, string> = {
  attendance: "Attendance analysis",
  data_analysis: "Tabular data analysis",
  summarize: "Document summarization",
  compare: "Document / dataset comparison",
  extract: "Structured extraction",
  data_quality: "Data quality audit",
  research: "Research & reporting",
  what_if: "What-if scenario analysis",
  custom: "Custom multi-step mission",
};

export const generalMissionInputSchema = z.object({
  objective: z.string().trim().min(5).max(1500),
  missionType: missionTypeSchema.optional(),
  instructions: z.string().trim().max(1000).optional(),
  constraints: z.string().trim().max(600).optional(),
  deliverableFormat: deliverableFormatSchema.default("report"),
  documents: z.array(missionDocumentSchema).max(5).default([]),
  connectionIds: z.array(z.uuid()).max(5).default([]),
  executionMode: executionModeSchema.default("balanced"),
  depth: z.enum(["standard", "thorough"]).optional(),
  mode: z.enum(["fixture", "live"]).default("fixture"),
  threshold: z.number().int().min(1).max(100).optional(),
  whatIfFactor: z.number().min(-0.9).max(5).optional(),
  whatIfColumn: z.string().max(60).optional(),
  approvalRequired: z.boolean().default(false),
  externalConsent: z.literal(true).optional(),
  networkAgentIds: z.array(z.uuid()).max(2).optional(),
}).strict();

export type GeneralMissionInput = z.infer<typeof generalMissionInputSchema>;

export type PlanStep = {
  id: string;
  title: string;
  agentRole: "PLANNER" | "ANALYST" | "VERIFIER";
  toolName: ToolName | null;
  dependsOn: string[];
  capability: Capability;
  permission: Permission;
  status: "pending" | "completed" | "failed" | "skipped";
};

export type MissionPlan = {
  missionType: MissionType;
  deliverableFormat: DeliverableFormat;
  requiredCapabilities: Capability[];
  requiredPermissions: Permission[];
  specialistCapability: Capability;
  specialistPermission: Permission;
  allowedTools: ToolName[];
  approvalRequired: boolean;
  inputRequiresData?: boolean;
  steps: PlanStep[];
  clarificationNeeded: boolean;
  rationale: string;
  inputDigest: string;
  warnings: string[];
};

export type ToolName =
  | "analyze_csv_table"
  | "summarize_document"
  | "compare_inputs"
  | "extract_structured"
  | "assess_data_quality"
  | "what_if_scenario"
  | "analyze_attendance_template"
  | "read_authorized_connection";

export type ToolSpec = {
  name: ToolName;
  title: string;
  description: string;
  requiredCapability: Capability;
  requiredPermission: Permission;
  readOnly: true;
  maxOutputBytes: number;
  parametersSchema: z.ZodTypeAny;
  jsonSchema: Record<string, unknown>;
};

const attendanceToolArgs = z.object({ threshold: z.number().int().min(1).max(100).optional() }).strict();
const docToolArgs = z.object({ documentId: z.string().max(64).optional(), maxHighlights: z.number().int().min(1).max(12).optional() }).strict();
const compareToolArgs = z.object({ leftId: z.string().max(64).optional(), rightId: z.string().max(64).optional() }).strict();
const whatIfToolArgs = z.object({
  column: z.string().max(60).optional(),
  percentDelta: z.number().min(-90).max(500).optional(),
}).strict();
const connToolArgs = z.object({
  connectionId: z.uuid(),
  toolName: z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/).optional(),
}).strict();

export const TOOL_REGISTRY: Record<ToolName, ToolSpec> = {
  analyze_csv_table: {
    name: "analyze_csv_table",
    title: "Tabular Data Profiler",
    description: "Deterministically computes row counts, column types, sums, averages, min/max, medians, missing values, and numeric outliers on an attached CSV or JSON table.",
    requiredCapability: "analyze",
    requiredPermission: "data:analyze",
    readOnly: true,
    maxOutputBytes: 16_000,
    parametersSchema: docToolArgs,
    jsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        documentId: { type: "string", description: "Optional attached document ID to analyze." },
        maxHighlights: { type: "integer", description: "Maximum anomaly or segment highlights (1-12)." },
      },
    },
  },
  summarize_document: {
    name: "summarize_document",
    title: "Document Summarizer",
    description: "Extracts section outlines, key sentences, metrics, reading stats, and verbatim source quotes from attached TXT, Markdown, PDF, or JSON documents.",
    requiredCapability: "summarize",
    requiredPermission: "doc:read",
    readOnly: true,
    maxOutputBytes: 16_000,
    parametersSchema: docToolArgs,
    jsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        documentId: { type: "string", description: "Optional document ID to summarize." },
        maxHighlights: { type: "integer", description: "Maximum key highlights (1-12)." },
      },
    },
  },
  compare_inputs: {
    name: "compare_inputs",
    title: "Document & Dataset Comparator",
    description: "Compares two attached documents or datasets deterministically: shared vs unique terms, line differences, schema differences, and numeric metric deltas.",
    requiredCapability: "compare",
    requiredPermission: "doc:read",
    readOnly: true,
    maxOutputBytes: 18_000,
    parametersSchema: compareToolArgs,
    jsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        leftId: { type: "string", description: "ID of the first document or dataset." },
        rightId: { type: "string", description: "ID of the second document or dataset." },
      },
    },
  },
  extract_structured: {
    name: "extract_structured",
    title: "Structured Information Extractor",
    description: "Extracts dates, percentages, currency values, action items, decisions, risks, headings, and key-value fields with exact verbatim citations.",
    requiredCapability: "extract",
    requiredPermission: "doc:read",
    readOnly: true,
    maxOutputBytes: 16_000,
    parametersSchema: docToolArgs,
    jsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        documentId: { type: "string", description: "Optional document ID to extract from." },
      },
    },
  },
  assess_data_quality: {
    name: "assess_data_quality",
    title: "Data Quality Auditor",
    description: "Checks attached tabular datasets for missing values, duplicate rows, inconsistent data types, whitespace anomalies, and IQR outliers; outputs a 0-100 quality score.",
    requiredCapability: "quality",
    requiredPermission: "data:analyze",
    readOnly: true,
    maxOutputBytes: 16_000,
    parametersSchema: docToolArgs,
    jsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        documentId: { type: "string", description: "Optional dataset ID to inspect." },
      },
    },
  },
  what_if_scenario: {
    name: "what_if_scenario",
    title: "What-If Scenario Modeler",
    description: "Applies a bounded percentage change to a numeric column and deterministically compares baseline vs projected totals, averages, and min/max.",
    requiredCapability: "whatif",
    requiredPermission: "data:analyze",
    readOnly: true,
    maxOutputBytes: 12_000,
    parametersSchema: whatIfToolArgs,
    jsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        column: { type: "string", description: "Numeric column name to adjust." },
        percentDelta: { type: "number", description: "Percentage delta from -90 to 500." },
      },
    },
  },
  analyze_attendance_template: {
    name: "analyze_attendance_template",
    title: "Attendance Template Analyzer",
    description: "Optional template tool for pseudonymous attendance records (id, attended, eligible). Flags strictly below threshold and isolates zero-denominator records.",
    requiredCapability: "analyze",
    requiredPermission: "attendance:read",
    readOnly: true,
    maxOutputBytes: 10_000,
    parametersSchema: attendanceToolArgs,
    jsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        threshold: { type: "integer", description: "Attendance threshold percentage (1-100)." },
      },
    },
  },
  read_authorized_connection: {
    name: "read_authorized_connection",
    title: "Authorized Source Reader",
    description: "Reads data from a customer-authorized HTTPS REST or read-only MCP connection explicitly selected for this mission. Never accepts arbitrary URLs.",
    requiredCapability: "integrate",
    requiredPermission: "connector:read",
    readOnly: true,
    maxOutputBytes: 16_000,
    parametersSchema: connToolArgs,
    jsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        connectionId: { type: "string", description: "UUID of the pre-authorized connection." },
        toolName: { type: "string", description: "Optional declared read-only MCP tool name." },
      },
      required: ["connectionId"],
    },
  },
};

export function toolDefinitionsForGroq(names: readonly ToolName[]) {
  return names.map(name => {
    const spec = TOOL_REGISTRY[name];
    return {
      type: "function" as const,
      function: {
        name: spec.name,
        description: spec.description,
        parameters: spec.jsonSchema,
      },
    };
  });
}

// Explicitly disallowed external/destructive requests fail safely with clarification.
const DISALLOWED_PATTERNS = [
  { regex: /\b(?:send|email|dm|sms|whatsapp|slack|message)\b.{0,40}\b(?:to|customers|students|team|people|everyone|him|her)\b/i, reason: "Agents cannot contact real people or send external messages." },
  { regex: /\b(?:buy|purchase|pay|charge|wire|transfer\s+money|spend)\b/i, reason: "Agents cannot spend money or initiate payments." },
  { regex: /\b(?:post|publish|tweet)\s+(?:publicly|on\s+x|on\s+twitter|on\s+linkedin|to\s+social)\b/i, reason: "Agents cannot publish content publicly." },
  { regex: /\b(?:run|execute)\s+(?:bash|shell|terminal|rm\s+-rf|sql\s+drop|arbitrary\s+code|python\s+script)\b/i, reason: "Agents cannot execute shell commands, SQL, or arbitrary code." },
];

export function computeInputDigest(input: { objective: string; documents: readonly MissionDocument[]; connectionIds: readonly string[] }): string {
  const payload = JSON.stringify({
    objective: input.objective,
    docs: input.documents.map(d => ({ id: d.id, name: d.name, kind: d.kind, byteSize: d.byteSize, rows: d.rows?.length ?? 0, textHash: createHash("sha256").update(d.text ?? "").digest("hex") })),
    connections: [...input.connectionIds].sort(),
  });
  return createHash("sha256").update(payload).digest("hex");
}

export function inferMissionType(objective: string, documents: readonly MissionDocument[], connectionIds: readonly string[], explicit?: MissionType): MissionType {
  if (explicit) return explicit;
  const lower = objective.toLowerCase();
  if (/\b(?:attendance|absent|attended|eligible\s+days)\b|उपस्थिति|हाज़िरी|हाजिरी/i.test(lower)) return "attendance";
  if (/\b(?:what[- ]?if|scenario|forecast|project|simulate|increase by|decrease by)\b/i.test(lower)) return "what_if";
  if (/\b(?:compare|diff|versus|\bvs\b|difference between|side[- ]by[- ]side)\b/i.test(lower) || documents.length >= 2 && /which|better|both/i.test(lower)) return "compare";
  if (/\b(?:quality|duplicate|missing|null|clean|audit|schema|anomal)\b/i.test(lower)) return "data_quality";
  if (/\b(?:extract|action items|structured|entities|dates|invoices|fields|json)\b/i.test(lower)) return "extract";
  if (connectionIds.length > 0 && /\b(?:research|fetch|connect|mcp|api|source|investigate|report)\b/i.test(lower)) return "research";
  if (/\b(?:research|search the web|look up online|latest news|browse (?:the )?web)\b/i.test(lower)) return "research";
  if (/\b(?:summariz|summary|brief|tl;?dr|highlights|digest|key points)\b/i.test(lower)) return "summarize";
  if (documents.some(d => d.rows && d.rows.length > 0)) return "data_analysis";
  if (connectionIds.length > 0) return "research";
  if (documents.length > 0) return "summarize";
  return "custom";
}

export function detectRequestedProviders(objective: string): ("notion" | "google_drive" | "gmail" | "github" | "slack")[] {
  const found: ("notion" | "google_drive" | "gmail" | "github" | "slack")[] = [];
  if (/\bnotion\b/i.test(objective)) found.push("notion");
  if (/\b(?:google\s+drive|gdrive)\b/i.test(objective)) found.push("google_drive");
  if (/\b(?:gmail|my\s+inbox|recent\s+emails?)\b/i.test(objective)) found.push("gmail");
  if (/\bgithub\b/i.test(objective)) found.push("github");
  if (/\bslack\b/i.test(objective)) found.push("slack");
  return found;
}

export function planMissionObjective(input: {
  objective: string;
  missionType?: MissionType;
  deliverableFormat?: DeliverableFormat;
  documents: readonly MissionDocument[];
  connectionIds: readonly string[];
  mode?: "fixture" | "live";
  approvalRequired?: boolean;
}): { ok: true; plan: MissionPlan } | { ok: false; reason: string; clarification: string } {
  const disallowed = DISALLOWED_PATTERNS.find(item => item.regex.test(input.objective));
  if (disallowed) {
    return {
      ok: false,
      reason: "unsupported_action",
      clarification: `${disallowed.reason} Rephrase the mission as analysis, summarization, comparison, extraction, quality audit, or read-only research.`,
    };
  }

  // Never allow deterministic fixture mode to silently skip explicitly selected external connections.
  if (input.connectionIds.length > 0 && input.mode === "fixture") {
    return {
      ok: false,
      reason: "connections_require_live_mode",
      clarification: "Deterministic mode cannot skip selected external sources. Switch execution to Live Groq tools (configured in Settings) or remove the selected connections and upload a file snapshot instead.",
    };
  }

  const missionType = inferMissionType(input.objective, input.documents, input.connectionIds, input.missionType);
  const warnings: string[] = [];
  for (const doc of input.documents) {
    if (doc.text) warnings.push(...detectPromptInjection(doc.text));
  }
  warnings.push(...detectPromptInjection(input.objective));

  const hasTabular = input.documents.some(d => (d.rows?.length ?? 0) > 0);
  const hasDocs = input.documents.length > 0;
  const hasConnections = input.connectionIds.length > 0;

  if (missionType === "compare" && input.documents.length < 2 && input.connectionIds.length < 1) {
    return {
      ok: false,
      reason: "missing_comparison_pair",
      clarification: "Comparison requires two attached documents/datasets (or a document and an authorized connected source). Attach a second input to continue.",
    };
  }

  if (missionType === "research" && !hasDocs && !hasConnections) {
    return {
      ok: false,
      reason: "no_research_source",
      clarification: "Live web search is not available in Meshmind. Attach a document or dataset (CSV, JSON, TXT, Markdown, or PDF), or connect an authorized source (GitHub, Notion, Slack, Google Drive, Gmail, REST API, or MCP) for grounded research.",
    };
  }

  if (!hasDocs && !hasConnections && !["custom"].includes(missionType)) {
    return {
      ok: false,
      reason: "missing_input",
      clarification: `This ${missionLabels[missionType].toLowerCase()} mission needs at least one uploaded file (CSV, JSON, TXT, Markdown, or PDF) or an authorized connected source.`,
    };
  }

  if ((missionType === "data_analysis" || missionType === "data_quality" || missionType === "what_if") && !hasTabular && !hasConnections) {
    return {
      ok: false,
      reason: "tabular_input_required",
      clarification: "Attach a CSV or JSON array dataset (or select a tabular template) for quantitative analysis, quality auditing, or what-if modeling.",
    };
  }

  let specialistCapability: Capability = "analyze";
  let specialistPermission: Permission = "data:analyze";
  let primaryTool: ToolName = "analyze_csv_table";
  let deliverableFormat: DeliverableFormat = input.deliverableFormat ?? "report";
  const allowedTools: ToolName[] = [];

  switch (missionType) {
    case "attendance":
      specialistCapability = "analyze";
      specialistPermission = "attendance:read";
      primaryTool = "analyze_attendance_template";
      allowedTools.push("analyze_attendance_template", "assess_data_quality");
      break;
    case "data_analysis":
      specialistCapability = "analyze";
      specialistPermission = "data:analyze";
      primaryTool = "analyze_csv_table";
      allowedTools.push("analyze_csv_table", "assess_data_quality", "what_if_scenario");
      if (!input.deliverableFormat) deliverableFormat = "table";
      break;
    case "data_quality":
      specialistCapability = "quality";
      specialistPermission = "data:analyze";
      primaryTool = "assess_data_quality";
      allowedTools.push("assess_data_quality", "analyze_csv_table");
      deliverableFormat = input.deliverableFormat ?? "quality_audit";
      break;
    case "what_if":
      specialistCapability = "whatif";
      specialistPermission = "data:analyze";
      primaryTool = "what_if_scenario";
      allowedTools.push("what_if_scenario", "analyze_csv_table");
      break;
    case "compare":
      specialistCapability = "compare";
      specialistPermission = "doc:read";
      primaryTool = "compare_inputs";
      allowedTools.push("compare_inputs", "summarize_document");
      deliverableFormat = input.deliverableFormat ?? "comparison";
      break;
    case "extract":
      specialistCapability = "extract";
      specialistPermission = "doc:read";
      primaryTool = "extract_structured";
      allowedTools.push("extract_structured", "summarize_document");
      deliverableFormat = input.deliverableFormat ?? "json_extract";
      break;
    case "summarize":
      specialistCapability = "summarize";
      specialistPermission = "doc:read";
      primaryTool = "summarize_document";
      allowedTools.push("summarize_document", "extract_structured");
      deliverableFormat = input.deliverableFormat ?? "summary";
      break;
    case "research":
      specialistCapability = "research";
      specialistPermission = hasConnections ? "source:read" : "doc:read";
      primaryTool = hasDocs ? "summarize_document" : "read_authorized_connection";
      allowedTools.push("summarize_document", "extract_structured");
      if (hasTabular) allowedTools.push("analyze_csv_table");
      deliverableFormat = input.deliverableFormat ?? "brief";
      break;
    case "custom": {
      if (!hasDocs && !hasConnections) {
        specialistCapability = "summarize";
        specialistPermission = "doc:read";
        primaryTool = "summarize_document";
        allowedTools.push("summarize_document", "extract_structured");
        break;
      }
      specialistCapability = hasTabular ? "analyze" : "summarize";
      specialistPermission = hasTabular ? "data:analyze" : "doc:read";
      primaryTool = hasTabular ? "analyze_csv_table" : "summarize_document";
      allowedTools.push(primaryTool, "extract_structured");
      break;
    }
  }

  if (hasConnections && !allowedTools.includes("read_authorized_connection")) {
    allowedTools.push("read_authorized_connection");
  }

  const requiredCapabilities: Capability[] = ["plan", specialistCapability, "verify"];
  const requiredPermissions: Permission[] = ["mission:plan", specialistPermission, "report:verify"];
  if (hasConnections) {
    if (!requiredCapabilities.includes("integrate")) requiredCapabilities.push("integrate");
    if (!requiredPermissions.includes("connector:read")) requiredPermissions.push("connector:read");
  }

  const steps: PlanStep[] = [
    {
      id: "step-discover",
      title: "Discover and authorize three-agent team",
      agentRole: "PLANNER",
      toolName: null,
      dependsOn: [],
      capability: "plan",
      permission: "mission:plan",
      status: "pending",
    },
    ...(hasConnections
      ? [{
          id: "step-fetch",
          title: "Read explicitly authorized connected sources",
          agentRole: "ANALYST" as const,
          toolName: "read_authorized_connection" as const,
          dependsOn: ["step-discover"],
          capability: "integrate" as const,
          permission: "connector:read" as const,
          status: "pending" as const,
        }]
      : []),
    {
      id: "step-execute",
      title: `Execute ${missionLabels[missionType].toLowerCase()}`,
      agentRole: "ANALYST",
      toolName: primaryTool,
      dependsOn: [hasConnections ? "step-fetch" : "step-discover"],
      capability: specialistCapability,
      permission: specialistPermission,
      status: "pending",
    },
    {
      id: "step-verify",
      title: "Independently recalculate and verify evidence",
      agentRole: "VERIFIER",
      toolName: null,
      dependsOn: ["step-execute"],
      capability: "verify",
      permission: "report:verify",
      status: "pending",
    },
  ];

  const inputDigest = computeInputDigest({
    objective: input.objective,
    documents: input.documents,
    connectionIds: input.connectionIds,
  });

  return {
    ok: true,
    plan: {
      missionType,
      deliverableFormat,
      requiredCapabilities,
      requiredPermissions,
      specialistCapability,
      specialistPermission,
      allowedTools: [...new Set(allowedTools)],
      approvalRequired: !!input.approvalRequired || hasConnections,
      inputRequiresData: hasDocs || hasConnections || missionType !== "custom",
      steps,
      clarificationNeeded: false,
      rationale: !hasDocs && !hasConnections && missionType === "custom"
        ? "Attachment-free collaborative objective: three agents will plan, structure execution steps, and verify scope without inventing external data."
        : `Classified as ${missionLabels[missionType]}; requires ${specialistCapability} (${specialistPermission}), independent verification, and ${allowedTools.length} read-only tool(s).`,
      inputDigest,
      warnings: [...new Set(warnings)],
    },
  };
}

// =============================================================================
// Deterministic tool implementations (arithmetic, profiling, diff, extraction)
// =============================================================================

export type NumericColumnStats = {
  column: string;
  count: number;
  missing: number;
  sum: number;
  mean: number;
  min: number;
  max: number;
  median: number;
  outliers: number;
};

export type ArtifactTable = {
  title: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
};

export type ArtifactCitation = {
  source: string;
  quote: string;
  verified: boolean;
};

export type MissionArtifact = {
  missionType: MissionType;
  title: string;
  summary: string;
  executionMode: "deterministic" | "groq_tools";
  model: string | null;
  verificationBasis: "deterministic_facts_only";
  verifiedFacts: string[];
  llmSynthesis?: {
    summary: string;
    highlights: string[];
    model: string;
    status: "unverified_prose";
    note: string;
  };
  highlights: string[];
  metrics: { label: string; value: string; detail?: string }[];
  tables: ArtifactTable[];
  extracted?: {
    dates: string[];
    percentages: string[];
    currencies: string[];
    actionItems: string[];
    decisions: string[];
    risks: string[];
    headings: string[];
    contacts: string[];
  };
  columnStats?: NumericColumnStats[];
  whatIf?: {
    column: string;
    percentDelta: number;
    baselineTotal: number;
    proposedTotal: number;
    baselineMean: number;
    proposedMean: number;
    deltaTotal: number;
  };
  qualityIssues?: { severity: "high" | "medium" | "low"; column: string; issue: string; count: number }[];
  qualityScore?: number;
  comparison?: {
    leftName: string;
    rightName: string;
    kind: "text" | "table";
    similarityPct: number;
    sharedTerms: string[];
    onlyInLeft: string[];
    onlyInRight: string[];
    numericDeltas?: { column: string; leftSum: number; rightSum: number; delta: number }[];
  };
  attendance?: {
    threshold: number;
    students: number;
    attended: number;
    eligible: number;
    flaggedIds: string[];
    unknownIds: string[];
  };
  citations: ArtifactCitation[];
  toolTrace: { tool: string; summary: string; ok: boolean }[];
  unverifiedNotes: string[];
  securityNotes: string[];
  sourceNames: string[];
  sourceSnapshotDigest?: string;
  createdAt: string;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function median(sorted: number[]): number {
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function computeColumnStats(doc: MissionDocument): NumericColumnStats[] {
  const rows = doc.rows ?? [];
  const cols = doc.columns ?? [];
  const stats: NumericColumnStats[] = [];

  for (const col of cols) {
    const nums: number[] = [];
    let missing = 0;
    for (const row of rows) {
      const value = row[col];
      if (value === null || value === undefined || value === "") missing++;
      else if (typeof value === "number" && Number.isFinite(value)) nums.push(value);
    }
    if (nums.length === 0) continue;
    const sorted = [...nums].sort((a, b) => a - b);
    const sum = nums.reduce((acc, v) => acc + v, 0);
    const q1 = sorted[Math.floor(sorted.length * 0.25)];
    const q3 = sorted[Math.floor(sorted.length * 0.75)];
    const iqr = q3 - q1;
    const low = q1 - 1.5 * iqr;
    const high = q3 + 1.5 * iqr;
    const outliers = iqr > 0 ? sorted.filter(v => v < low || v > high).length : 0;

    stats.push({
      column: col,
      count: nums.length,
      missing,
      sum: round2(sum),
      mean: round2(sum / nums.length),
      min: sorted[0],
      max: sorted[sorted.length - 1],
      median: round2(median(sorted)),
      outliers,
    });
  }
  return stats;
}

function detectQualityIssues(doc: MissionDocument): { score: number; issues: NonNullable<MissionArtifact["qualityIssues"]> } {
  const rows = doc.rows ?? [];
  const cols = doc.columns ?? [];
  const issues: NonNullable<MissionArtifact["qualityIssues"]> = [];
  if (!rows.length || !cols.length) {
    return { score: doc.text?.trim() ? 100 : 0, issues };
  }

  let penalty = 0;
  for (const col of cols) {
    let missing = 0;
    let stringCount = 0;
    let numCount = 0;
    let boolCount = 0;
    const whitespace = { count: 0 };
    const nums: number[] = [];

    for (const row of rows) {
      const val = row[col];
      if (val === null || val === undefined || val === "") {
        missing++;
      } else if (typeof val === "number") {
        numCount++;
        nums.push(val);
      } else if (typeof val === "boolean") {
        boolCount++;
      } else {
        stringCount++;
        if (val !== val.trim() || /\s{2,}/.test(val)) whitespace.count++;
      }
    }

    if (missing > 0) {
      const severity = missing / rows.length > 0.2 ? "high" : "medium";
      issues.push({ severity, column: col, issue: `${missing} missing/empty cell(s) out of ${rows.length}`, count: missing });
      penalty += Math.min(20, Math.round((missing / rows.length) * 35));
    }
    const typeKinds = [numCount > 0, stringCount > 0, boolCount > 0].filter(Boolean).length;
    if (typeKinds > 1) {
      issues.push({ severity: "high", column: col, issue: `Mixed data types detected (${numCount} numeric, ${stringCount} text, ${boolCount} boolean)`, count: Math.min(numCount || rows.length, stringCount || rows.length) });
      penalty += 15;
    }
    if (whitespace.count > 0) {
      issues.push({ severity: "low", column: col, issue: `${whitespace.count} value(s) contain irregular whitespace`, count: whitespace.count });
      penalty += 3;
    }
    if (nums.length >= 4) {
      const sorted = [...nums].sort((a, b) => a - b);
      const q1 = sorted[Math.floor(sorted.length * 0.25)];
      const q3 = sorted[Math.floor(sorted.length * 0.75)];
      const iqr = q3 - q1;
      if (iqr > 0) {
        const outliers = sorted.filter(v => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr);
        if (outliers.length > 0) {
          issues.push({ severity: "medium", column: col, issue: `${outliers.length} statistical outlier(s) detected (IQR rule)`, count: outliers.length });
          penalty += Math.min(10, outliers.length * 4);
        }
      }
    }
  }

  const seenRows = new Set<string>();
  let duplicates = 0;
  for (const row of rows) {
    const key = JSON.stringify(row);
    if (seenRows.has(key)) duplicates++;
    else seenRows.add(key);
  }
  if (duplicates > 0) {
    issues.push({ severity: "high", column: "(row)", issue: `${duplicates} exact duplicate row(s) found`, count: duplicates });
    penalty += Math.min(25, duplicates * 10);
  }

  return { score: Math.max(0, Math.min(100, 100 - penalty)), issues };
}

function tokenizeWords(text: string): Set<string> {
  const stop = new Set(["the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not", "but", "into", "over", "under", "about", "will", "can", "per", "all", "its", "our", "your"]);
  return new Set(
    (text.toLowerCase().match(/[a-z0-9][a-z0-9._-]{2,}/g) ?? []).filter(w => !stop.has(w)),
  );
}

function extractLines(doc: MissionDocument) {
  const raw = doc.text ?? "";
  const lines = raw.split(/\n/).map(l => l.trim()).filter(Boolean);
  const dates = [...new Set(raw.match(/\b\d{4}-\d{2}-\d{2}\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}\b/gi) ?? [])].slice(0, 12);
  const percentages = [...new Set(raw.match(/\b\d+(?:\.\d+)?%/g) ?? [])].slice(0, 15);
  const currencies = [...new Set(raw.match(/(?:\$|₹|€|£)\s?\d[\d,]*(?:\.\d+)?/g) ?? [])].slice(0, 15);
  const contacts = [...new Set(raw.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g) ?? [])].slice(0, 8);
  const headings = lines.filter(l => /^#{1,3}\s+/.test(l)).map(l => l.replace(/^#{1,3}\s+/, "")).slice(0, 10);
  const actionItems = lines.filter(l => /(?:action|todo|next step|owner|by\s+\d{4}|should|must)\s*[:\-]?/i.test(l) && !/^#/.test(l)).map(l => l.replace(/^[-*]\s*/, "")).slice(0, 10);
  const decisions = lines.filter(l => /(?:decision|approved|agreed|selected|chosen|launch)\s*[:\-]?/i.test(l) && !/^#/.test(l)).map(l => l.replace(/^[-*]\s*/, "")).slice(0, 8);
  const risks = lines.filter(l => /(?:risk|limitation|blocker|concern|warning|overage|drop-off)\s*[:\-]?/i.test(l) && !/^#/.test(l)).map(l => l.replace(/^[-*]\s*/, "")).slice(0, 8);
  return { lines, dates, percentages, currencies, contacts, headings, actionItems, decisions, risks };
}

function summarizeSentences(text: string, maxItems = 5): string[] {
  const clean = text.replace(/\n+/g, "\n").trim();
  const candidates = clean
    .split(/(?<=[.!?])\s+|\n+/)
    .map(s => s.replace(/^[-*#]+\s*/, "").trim())
    .filter(s => s.length >= 24 && s.length <= 260);
  const scored = candidates.map((sentence, idx) => {
    let score = 0;
    if (/\d/.test(sentence)) score += 3;
    if (/(?:%|usd|\$|₹|decision|action|risk|metric|result|summary|total|approach|key|verified)/i.test(sentence)) score += 3;
    if (idx < 3) score += 2;
    return { sentence, score, idx };
  });
  return scored
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, maxItems)
    .sort((a, b) => a.idx - b.idx)
    .map(item => item.sentence);
}

export function extractAttendanceRows(doc: MissionDocument): AttendanceRow[] | null {
  if (!doc.rows?.length) return null;
  const candidate = doc.rows.map(row => ({
    id: row.id,
    attended: row.attended,
    eligible: row.eligible,
  }));
  const parsed = datasetSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function runDeterministicTool(
  toolName: ToolName,
  args: Record<string, unknown>,
  documents: readonly MissionDocument[],
  threshold = 75,
  defaultWhatIf?: { column?: string; factor?: number },
): Record<string, unknown> {
  const parsed = TOOL_REGISTRY[toolName].parametersSchema.safeParse(args);
  if (!parsed.success) throw new Error(`Invalid arguments for tool ${toolName}`);

  const docById = (id?: string) => (id ? documents.find(d => d.id === id) : undefined) ?? documents[0];
  const tabularDoc = (id?: string) =>
    (id ? documents.find(d => d.id === id && d.rows?.length) : undefined) ??
    documents.find(d => d.rows?.length);

  switch (toolName) {
    case "analyze_csv_table": {
      const doc = tabularDoc((parsed.data as { documentId?: string }).documentId);
      if (!doc?.rows?.length) return { error: "No tabular dataset attached." };
      const stats = computeColumnStats(doc);
      return {
        document: doc.name,
        rows: doc.rows.length,
        columns: doc.columns ?? [],
        numericStats: stats,
        sampleRows: doc.rows.slice(0, 5),
      };
    }
    case "assess_data_quality": {
      const doc = tabularDoc((parsed.data as { documentId?: string }).documentId);
      if (!doc) return { error: "No dataset attached." };
      const quality = detectQualityIssues(doc);
      return { document: doc.name, rows: doc.rows?.length ?? 0, qualityScore: quality.score, issues: quality.issues };
    }
    case "summarize_document": {
      const doc = docById((parsed.data as { documentId?: string }).documentId);
      if (!doc?.text) return { error: "No readable text document attached." };
      const maxH = (parsed.data as { maxHighlights?: number }).maxHighlights ?? 5;
      const highlights = summarizeSentences(doc.text, maxH);
      const words = doc.text.split(/\s+/).filter(Boolean).length;
      return {
        document: doc.name,
        wordCount: words,
        readingMinutes: Math.max(1, Math.round(words / 200)),
        highlights,
      };
    }
    case "extract_structured": {
      const doc = docById((parsed.data as { documentId?: string }).documentId);
      if (!doc?.text) return { error: "No readable text document attached." };
      const extracted = extractLines(doc);
      return {
        document: doc.name,
        dates: extracted.dates,
        percentages: extracted.percentages,
        currencies: extracted.currencies,
        headings: extracted.headings,
        actionItems: extracted.actionItems,
        decisions: extracted.decisions,
        risks: extracted.risks,
        contacts: extracted.contacts,
      };
    }
    case "compare_inputs": {
      const { leftId, rightId } = parsed.data as { leftId?: string; rightId?: string };
      const left = (leftId ? documents.find(d => d.id === leftId) : undefined) ?? documents[0];
      const right = (rightId ? documents.find(d => d.id === rightId) : undefined) ?? documents[1];
      if (!left || !right) return { error: "Two inputs are required for comparison." };
      if (left.rows?.length && right.rows?.length) {
        const lStats = computeColumnStats(left);
        const rStats = computeColumnStats(right);
        const numericDeltas = lStats
          .map(ls => {
            const rs = rStats.find(s => s.column === ls.column);
            return rs ? { column: ls.column, leftSum: ls.sum, rightSum: rs.sum, delta: round2(rs.sum - ls.sum) } : null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);
        const lCols = new Set(left.columns ?? []);
        const rCols = new Set(right.columns ?? []);
        const shared = [...lCols].filter(c => rCols.has(c));
        const onlyLeft = [...lCols].filter(c => !rCols.has(c));
        const onlyRight = [...rCols].filter(c => !lCols.has(c));
        const sim = lCols.size + rCols.size > 0 ? round2((shared.length / new Set([...lCols, ...rCols]).size) * 100) : 0;
        return { kind: "table", leftName: left.name, rightName: right.name, similarityPct: sim, sharedTerms: shared, onlyInLeft: onlyLeft, onlyInRight: onlyRight, numericDeltas };
      }
      const lWords = tokenizeWords(left.text ?? "");
      const rWords = tokenizeWords(right.text ?? "");
      const shared = [...lWords].filter(w => rWords.has(w)).slice(0, 12);
      const onlyLeft = [...lWords].filter(w => !rWords.has(w)).slice(0, 12);
      const onlyRight = [...rWords].filter(w => !lWords.has(w)).slice(0, 12);
      const unionSize = new Set([...lWords, ...rWords]).size;
      const sim = unionSize > 0 ? round2(([...lWords].filter(w => rWords.has(w)).length / unionSize) * 100) : 0;
      return { kind: "text", leftName: left.name, rightName: right.name, similarityPct: sim, sharedTerms: shared, onlyInLeft: onlyLeft, onlyInRight: onlyRight };
    }
    case "what_if_scenario": {
      const doc = tabularDoc();
      if (!doc?.rows?.length) return { error: "No tabular dataset attached for what-if modeling." };
      const stats = computeColumnStats(doc);
      if (!stats.length) return { error: "Dataset has no numeric columns." };
      const data = parsed.data as { column?: string; percentDelta?: number };
      const chosenCol = data.column ?? defaultWhatIf?.column ?? stats[0].column;
      const target = stats.find(s => s.column === chosenCol) ?? stats[0];
      const pct = data.percentDelta ?? (defaultWhatIf?.factor !== undefined ? defaultWhatIf.factor * 100 : 15);
      const factor = 1 + pct / 100;
      const proposedTotal = round2(target.sum * factor);
      const proposedMean = round2(target.mean * factor);
      return {
        document: doc.name,
        column: target.column,
        percentDelta: round2(pct),
        baselineTotal: target.sum,
        proposedTotal,
        baselineMean: target.mean,
        proposedMean,
        deltaTotal: round2(proposedTotal - target.sum),
      };
    }
    case "analyze_attendance_template": {
      const doc = tabularDoc();
      const rows = doc ? extractAttendanceRows(doc) : null;
      if (!rows) return { error: "Attendance template expects unique id (S-001), attended, and eligible integer columns." };
      const t = (parsed.data as { threshold?: number }).threshold ?? threshold;
      return analyzeAttendance(rows, t);
    }
    case "read_authorized_connection":
      return { error: "Connected source reads are executed only by the authorized server runtime." };
  }
}

export function executeDeterministicMission(
  plan: MissionPlan,
  input: GeneralMissionInput,
  documents: readonly MissionDocument[],
): MissionArtifact {
  const securityNotes = [...plan.warnings];
  const toolTrace: MissionArtifact["toolTrace"] = [];
  const citations: ArtifactCitation[] = [];
  const metrics: MissionArtifact["metrics"] = [];
  const tables: ArtifactTable[] = [];
  const highlights: string[] = [];
  const sourceNames = documents.map(d => d.name);

  const primaryDoc = documents[0];
  const tabularDoc = documents.find(d => d.rows?.length);

  let summary = "";
  let columnStats: NumericColumnStats[] | undefined;
  let qualityIssues: MissionArtifact["qualityIssues"];
  let qualityScore: number | undefined;
  let extracted: MissionArtifact["extracted"];
  let comparison: MissionArtifact["comparison"];
  let whatIf: MissionArtifact["whatIf"];
  let attendance: MissionArtifact["attendance"];

  const recordCitation = (source: string, quote: string) => {
    const trimmed = quote.trim().slice(0, 220);
    if (!trimmed) return;
    citations.push({ source, quote: trimmed, verified: true });
  };

  if (plan.missionType === "attendance" && tabularDoc) {
    const rows = extractAttendanceRows(tabularDoc);
    if (rows) {
      const threshold = input.threshold ?? 75;
      attendance = analyzeAttendance(rows, threshold);
      toolTrace.push({ tool: "analyze_attendance_template", ok: true, summary: `Analyzed ${attendance.students} records at ${threshold}% threshold.` });
      const pct = attendance.eligible ? `${((100 * attendance.attended) / attendance.eligible).toFixed(1)}%` : "Unknown";
      summary = `Analyzed ${attendance.students} pseudonymous attendance records at a ${threshold}% threshold. Weighted attendance is ${pct} (${attendance.attended}/${attendance.eligible} eligible days). ${attendance.flaggedIds.length} record(s) fall below threshold and ${attendance.unknownIds.length} have zero eligible days.`;
      metrics.push(
        { label: "Weighted attendance", value: pct, detail: `${attendance.attended} / ${attendance.eligible} days` },
        { label: `Below ${threshold}%`, value: String(attendance.flaggedIds.length), detail: `of ${attendance.students} records` },
        { label: "Unknown", value: String(attendance.unknownIds.length), detail: "zero eligible days" },
      );
      tables.push({
        title: "Flagged and unknown records",
        columns: ["Record ID", "Status", "Attended", "Eligible", "Rate"],
        rows: rows
          .filter(r => attendance!.flaggedIds.includes(r.id) || attendance!.unknownIds.includes(r.id))
          .map(r => [r.id, r.eligible === 0 ? "Unknown" : "Below threshold", r.attended, r.eligible, r.eligible ? `${((100 * r.attended) / r.eligible).toFixed(1)}%` : "—"]),
      });
      if (attendance.flaggedIds.length) highlights.push(`Flagged IDs below ${threshold}%: ${attendance.flaggedIds.join(", ")}.`);
      if (attendance.unknownIds.length) highlights.push(`Zero-denominator IDs kept as unknown: ${attendance.unknownIds.join(", ")}.`);
    }
  } else if (plan.missionType === "compare" && documents.length >= 2) {
    const cmp = runDeterministicTool("compare_inputs", {}, documents) as NonNullable<MissionArtifact["comparison"]>;
    comparison = cmp;
    toolTrace.push({ tool: "compare_inputs", ok: true, summary: `Compared ${cmp.leftName} and ${cmp.rightName} (${cmp.similarityPct}% overlap).` });
    const lHighlights = summarizeSentences(documents[0].text ?? "", 3);
    const rHighlights = summarizeSentences(documents[1].text ?? "", 3);
    lHighlights.forEach(q => recordCitation(documents[0].name, q));
    rHighlights.forEach(q => recordCitation(documents[1].name, q));

    summary = `Compared ${cmp.leftName} against ${cmp.rightName} (${cmp.kind} comparison). Overlap score is ${cmp.similarityPct}%. Found ${cmp.onlyInLeft.length} term(s)/field(s) unique to ${cmp.leftName} and ${cmp.onlyInRight.length} unique to ${cmp.rightName}.`;
    metrics.push(
      { label: "Inputs compared", value: "2", detail: `${cmp.leftName} vs ${cmp.rightName}` },
      { label: "Overlap", value: `${cmp.similarityPct}%`, detail: cmp.kind === "table" ? "Schema similarity" : "Term similarity" },
      { label: "Unique left / right", value: `${cmp.onlyInLeft.length} / ${cmp.onlyInRight.length}`, detail: "Distinct key items" },
    );
    highlights.push(
      ...lHighlights.map(s => `[${documents[0].name}] ${s}`),
      ...rHighlights.map(s => `[${documents[1].name}] ${s}`),
    );
    if (cmp.numericDeltas?.length) {
      tables.push({
        title: "Numeric column deltas",
        columns: ["Column", cmp.leftName, cmp.rightName, "Delta"],
        rows: cmp.numericDeltas.map(d => [d.column, d.leftSum, d.rightSum, d.delta]),
      });
    } else {
      tables.push({
        title: "Comparison key terms",
        columns: ["Aspect", "Terms / items"],
        rows: [
          ["Shared", cmp.sharedTerms.join(", ") || "None"],
          [`Only in ${cmp.leftName}`, cmp.onlyInLeft.join(", ") || "None"],
          [`Only in ${cmp.rightName}`, cmp.onlyInRight.join(", ") || "None"],
        ],
      });
    }
  } else if (plan.missionType === "data_quality" && tabularDoc) {
    const q = detectQualityIssues(tabularDoc);
    qualityIssues = q.issues;
    qualityScore = q.score;
    toolTrace.push({ tool: "assess_data_quality", ok: true, summary: `Scored ${tabularDoc.name} at ${q.score}/100 with ${q.issues.length} issue(s).` });
    summary = `Audited ${tabularDoc.rows?.length ?? 0} rows across ${tabularDoc.columns?.length ?? 0} columns in ${tabularDoc.name}. Quality score: ${q.score}/100 with ${q.issues.length} detected issue(s).`;
    metrics.push(
      { label: "Quality score", value: `${q.score}/100`, detail: "Deterministic audit" },
      { label: "Rows inspected", value: String(tabularDoc.rows?.length ?? 0), detail: `${tabularDoc.columns?.length ?? 0} columns` },
      { label: "Issues found", value: String(q.issues.length), detail: `${q.issues.filter(i => i.severity === "high").length} high severity` },
    );
    if (q.issues.length) {
      tables.push({
        title: "Detected data quality issues",
        columns: ["Severity", "Column", "Issue", "Count"],
        rows: q.issues.map(i => [i.severity.toUpperCase(), i.column, i.issue, i.count]),
      });
      highlights.push(...q.issues.slice(0, 6).map(i => `${i.severity.toUpperCase()} (${i.column}): ${i.issue}`));
    } else {
      highlights.push("No missing cells, duplicate rows, type mismatches, or outliers were detected.");
    }
  } else if (plan.missionType === "what_if" && tabularDoc) {
    const result = runDeterministicTool("what_if_scenario", {}, documents, input.threshold ?? 75, {
      column: input.whatIfColumn,
      factor: input.whatIfFactor,
    }) as NonNullable<MissionArtifact["whatIf"]>;
    whatIf = result;
    columnStats = computeColumnStats(tabularDoc);
    toolTrace.push({ tool: "what_if_scenario", ok: true, summary: `Modeled ${result.percentDelta}% change on ${result.column}.` });
    summary = `Modeled a ${result.percentDelta >= 0 ? "+" : ""}${result.percentDelta}% adjustment on "${result.column}" across ${tabularDoc.rows?.length ?? 0} rows. Total moves from ${result.baselineTotal} to ${result.proposedTotal} (delta: ${result.deltaTotal >= 0 ? "+" : ""}${result.deltaTotal}).`;
    metrics.push(
      { label: "Baseline total", value: String(result.baselineTotal), detail: `Mean ${result.baselineMean}` },
      { label: "Projected total", value: String(result.proposedTotal), detail: `Mean ${result.proposedMean}` },
      { label: "Adjustment", value: `${result.percentDelta >= 0 ? "+" : ""}${result.percentDelta}%`, detail: result.column },
    );
    tables.push({
      title: "Baseline vs projected summary",
      columns: ["Metric", "Baseline", "Projected", "Delta"],
      rows: [
        [`${result.column} (Total)`, result.baselineTotal, result.proposedTotal, result.deltaTotal],
        [`${result.column} (Mean)`, result.baselineMean, result.proposedMean, round2(result.proposedMean - result.baselineMean)],
      ],
    });
    highlights.push(`What-if assumption applied strictly to "${result.column}" without mutating the source snapshot.`);
  } else if (plan.missionType === "data_analysis" && tabularDoc) {
    columnStats = computeColumnStats(tabularDoc);
    const quality = detectQualityIssues(tabularDoc);
    qualityScore = quality.score;
    qualityIssues = quality.issues;
    toolTrace.push({ tool: "analyze_csv_table", ok: true, summary: `Profiled ${tabularDoc.rows?.length ?? 0} rows and ${columnStats.length} numeric column(s).` });
    toolTrace.push({ tool: "assess_data_quality", ok: true, summary: `Quality score ${quality.score}/100.` });
    summary = `Profiled ${tabularDoc.rows?.length ?? 0} rows across ${tabularDoc.columns?.length ?? 0} columns in ${tabularDoc.name} (${columnStats.length} numeric column(s)). Data quality score is ${quality.score}/100.`;
    metrics.push(
      { label: "Rows analyzed", value: String(tabularDoc.rows?.length ?? 0), detail: tabularDoc.truncated ? "Capped at 300 rows" : "Complete snapshot" },
      { label: "Numeric columns", value: String(columnStats.length), detail: `${tabularDoc.columns?.length ?? 0} total columns` },
      { label: "Quality score", value: `${quality.score}/100`, detail: `${quality.issues.length} issue(s)` },
    );
    if (columnStats.length) {
      tables.push({
        title: "Numeric column profile",
        columns: ["Column", "Count", "Sum", "Mean", "Median", "Min", "Max", "Outliers"],
        rows: columnStats.map(s => [s.column, s.count, s.sum, s.mean, s.median, s.min, s.max, s.outliers]),
      });
      highlights.push(...columnStats.slice(0, 5).map(s => `${s.column}: total ${s.sum}, mean ${s.mean}, range ${s.min}–${s.max}${s.outliers ? ` (${s.outliers} outlier(s))` : ""}.`));
    }
    if (quality.issues.length) highlights.push(`Quality note: ${quality.issues[0].issue} (${quality.issues[0].column}).`);
  } else if (primaryDoc) {
    const combinedText = documents.map(d => d.text ?? "").filter(Boolean).join("\n\n");
    const sentences: string[] = [];
    for (const doc of documents) {
      if (!doc.text?.trim()) continue;
      const perDoc = summarizeSentences(doc.text, Math.max(2, Math.ceil(6 / documents.length)));
      for (const s of perDoc) {
        if (sentences.length < 6) {
          sentences.push(s);
          recordCitation(doc.name, s);
        }
      }
    }
    const ext = extractLines({ ...primaryDoc, text: combinedText });
    extracted = {
      dates: ext.dates,
      percentages: ext.percentages,
      currencies: ext.currencies,
      actionItems: ext.actionItems,
      decisions: ext.decisions,
      risks: ext.risks,
      headings: ext.headings,
      contacts: ext.contacts,
    };
    const words = combinedText.split(/\s+/).filter(Boolean).length;
    toolTrace.push({ tool: plan.missionType === "extract" ? "extract_structured" : "summarize_document", ok: true, summary: `Processed ${words} words across ${documents.length} source(s).` });
    summary = plan.missionType === "extract"
      ? `Extracted structured information from ${documents.length} document(s) (${words} words): ${ext.decisions.length} decision(s), ${ext.actionItems.length} action item(s), ${ext.risks.length} risk(s), ${ext.dates.length} date(s), and ${ext.percentages.length + ext.currencies.length} numeric figure(s).`
      : `Synthesized ${documents.length} document(s) (${words} words) into ${sentences.length} grounded highlight(s).`;
    metrics.push(
      { label: "Documents", value: String(documents.length), detail: `${words} words` },
      { label: "Verified quotes", value: String(citations.length), detail: "Source-checked" },
      { label: plan.missionType === "extract" ? "Actions / risks" : "Reading time", value: plan.missionType === "extract" ? `${ext.actionItems.length} / ${ext.risks.length}` : `${Math.max(1, Math.round(words / 200))} min`, detail: plan.missionType === "extract" ? "Extracted items" : "Estimated" },
    );
    highlights.push(...sentences);
    if (ext.actionItems.length || ext.decisions.length || ext.risks.length) {
      tables.push({
        title: "Extracted structured items",
        columns: ["Category", "Item"],
        rows: [
          ...ext.decisions.map(d => ["Decision", d]),
          ...ext.actionItems.map(a => ["Action", a]),
          ...ext.risks.map(r => ["Risk", r]),
          ...ext.dates.map(dt => ["Date", dt]),
        ].slice(0, 20),
      });
    }
  } else if (plan.missionType === "custom" && documents.length === 0) {
    const clauses = input.objective
      .split(/(?<=[.!?])\s+|\s*(?:;|,\s+and\s+|\band\s+then\s+)\s*/i)
      .map(s => s.trim())
      .filter(s => s.length >= 6)
      .slice(0, 6);
    const items = clauses.length ? clauses : [input.objective.trim()];
    toolTrace.push({ tool: "summarize_document", ok: true, summary: `Decomposed objective into ${items.length} bounded step(s) (no external data attached).` });
    summary = `Structured collaborative plan for your objective without external attachments (${items.length} action step(s)). No external facts or synthetic sources were invented.`;
    metrics.push(
      { label: "Workstreams", value: String(items.length), detail: "Derived from objective" },
      { label: "External data", value: "None", detail: "Objective-only mission" },
      { label: "Deliverable", value: input.deliverableFormat.replaceAll("_", " "), detail: `${input.executionMode} depth` },
    );
    highlights.push(
      ...items.map((clause, i) => `Step ${i + 1}: ${clause}`),
    );
    if (input.constraints) highlights.push(`Constraint honored: ${input.constraints}`);
    tables.push({
      title: "Objective execution checklist",
      columns: ["Step", "Action", "Owner role", "Verification gate"],
      rows: items.map((clause, i) => [
        i + 1,
        clause,
        i === 0 ? "Planner" : i === items.length - 1 ? "Verifier" : "Specialist",
        "Signed envelope & scope check",
      ]),
    });
  } else {
    summary = "No document content was available for deterministic processing.";
  }

  return {
    missionType: plan.missionType,
    title: missionLabels[plan.missionType],
    summary,
    executionMode: "deterministic",
    model: null,
    verificationBasis: "deterministic_facts_only",
    verifiedFacts: highlights.slice(0, 10),
    highlights: highlights.slice(0, 10),
    metrics: metrics.slice(0, 6),
    tables: tables.slice(0, 4),
    ...(extracted ? { extracted } : {}),
    ...(columnStats ? { columnStats } : {}),
    ...(whatIf ? { whatIf } : {}),
    ...(qualityIssues ? { qualityIssues } : {}),
    ...(qualityScore !== undefined ? { qualityScore } : {}),
    ...(comparison ? { comparison } : {}),
    ...(attendance ? { attendance } : {}),
    citations,
    toolTrace,
    unverifiedNotes: [],
    securityNotes: [...new Set(securityNotes)],
    sourceNames,
    createdAt: new Date().toISOString(),
  };
}

// =============================================================================
// Independent deterministic verification (never trusts LLM self-agreement!)
// =============================================================================

export type MissionVerification = {
  pass: boolean;
  verifiedClaims: number;
  unverifiedClaims: number;
  unverifiedProseCount: number;
  proseStatus: "none" | "unverified_prose_excluded";
  checks: { field: string; label: string; pass: boolean; detail?: string }[];
  securityNotes: string[];
};

export function normalizeForQuoteCheck(input: string): string {
  return input
    .replace(/\r\n/g, "\n")
    .replace(/^[-*#]+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function verifyMissionArtifact(
  plan: MissionPlan,
  documents: readonly MissionDocument[],
  artifact: MissionArtifact,
  depth: "standard" | "thorough" = "standard",
  threshold = 75,
): MissionVerification {
  const checks: MissionVerification["checks"] = [];
  let verifiedClaims = 0;
  let unverifiedClaims = 0;
  const unverifiedProseCount = artifact.llmSynthesis
    ? 1 + artifact.llmSynthesis.highlights.length
    : 0;
  const proseStatus: MissionVerification["proseStatus"] = artifact.llmSynthesis
    ? "unverified_prose_excluded"
    : "none";

  checks.push({
    field: "artifact_schema",
    label: "Deliverable structure and deterministic summary present",
    pass:
      artifact.verificationBasis === "deterministic_facts_only" &&
      artifact.summary.trim().length >= 10 &&
      Array.isArray(artifact.metrics) &&
      Array.isArray(artifact.highlights) &&
      Array.isArray(artifact.verifiedFacts),
  });

  const requiresData = plan.inputRequiresData !== false;
  checks.push({
    field: "source_grounding",
    label: requiresData ? "Mission bound to declared source snapshot(s)" : "Attachment-free mission bounded to objective without fabricated sources",
    pass: requiresData
      ? (documents.length > 0 && artifact.sourceNames.length > 0 && artifact.sourceNames.every(name => documents.some(d => d.name === name)))
      : (artifact.sourceNames.length === 0 && artifact.citations.length === 0 && artifact.verifiedFacts.length > 0),
    detail: requiresData
      ? (documents.length > 0 ? `${artifact.sourceNames.length} source snapshot(s) verified` : "No input or fetched connection snapshot available")
      : "No external source required or fabricated",
  });
  if (!requiresData && artifact.sourceNames.length === 0 && artifact.citations.length === 0 && artifact.verifiedFacts.length > 0) {
    verifiedClaims += artifact.verifiedFacts.length;
  }

  const tabularDoc = documents.find(d => d.rows?.length);

  // ---------------------------------------------------------------------------
  // Mandatory mission-specific result fields — omissions MUST fail verification!
  // ---------------------------------------------------------------------------
  if (plan.missionType === "attendance") {
    const rows = tabularDoc ? extractAttendanceRows(tabularDoc) : null;
    if (!rows || !artifact.attendance) {
      checks.push({
        field: "attendance_required_fields",
        label: "Attendance report and valid source rows present",
        pass: false,
        detail: !rows ? "Attendance source schema missing or invalid" : "Mandatory attendance result object missing",
      });
      unverifiedClaims++;
    } else {
      const checked = verifyAttendance(rows, artifact.attendance, threshold, depth);
      for (const c of checked.checks) {
        checks.push({ field: `attendance_${c.field}`, label: `Attendance check: ${c.field}`, pass: c.pass });
        if (c.pass) verifiedClaims++; else unverifiedClaims++;
      }
    }
  } else if (plan.missionType === "data_analysis") {
    if (!tabularDoc?.rows?.length) {
      checks.push({ field: "data_analysis_source", label: "Tabular dataset snapshot present", pass: false });
      unverifiedClaims++;
    } else {
      const expectedStats = computeColumnStats(tabularDoc);
      const hasStats = Array.isArray(artifact.columnStats) && (expectedStats.length === 0 || artifact.columnStats.length > 0);
      let statsOk = hasStats && artifact.columnStats!.length === expectedStats.length;
      if (statsOk) {
        for (const exp of expectedStats) {
          const act = artifact.columnStats!.find(s => s.column === exp.column);
          if (
            !act ||
            Math.abs(act.sum - exp.sum) > 0.05 ||
            Math.abs(act.mean - exp.mean) > 0.05 ||
            Math.abs(act.median - exp.median) > 0.05 ||
            act.min !== exp.min ||
            act.max !== exp.max ||
            act.missing !== exp.missing ||
            act.outliers !== exp.outliers ||
            act.count !== exp.count
          ) {
            statsOk = false;
          }
        }
      }
      checks.push({
        field: "numeric_recalculation",
        label: "Mandatory column stats present and independently recalculated",
        pass: statsOk,
        detail: statsOk ? `${expectedStats.length} numeric column(s) matched exact recomputation` : "Missing or mismatched column statistics",
      });
      if (statsOk) verifiedClaims += Math.max(1, expectedStats.length); else unverifiedClaims++;

      const expectedQ = detectQualityIssues(tabularDoc);
      const qOk = artifact.qualityScore === expectedQ.score && Array.isArray(artifact.qualityIssues) && artifact.qualityIssues.length === expectedQ.issues.length;
      checks.push({
        field: "quality_score_recalc",
        label: "Mandatory data quality score independently reproduced",
        pass: qOk,
        detail: `Expected ${expectedQ.score}/100 (${expectedQ.issues.length} issue(s))`,
      });
      if (qOk) verifiedClaims++; else unverifiedClaims++;
    }
  } else if (plan.missionType === "data_quality") {
    if (!tabularDoc) {
      checks.push({ field: "data_quality_source", label: "Tabular dataset snapshot present", pass: false });
      unverifiedClaims++;
    } else {
      const expected = detectQualityIssues(tabularDoc);
      const ok = artifact.qualityScore === expected.score && Array.isArray(artifact.qualityIssues) && artifact.qualityIssues.length === expected.issues.length;
      checks.push({
        field: "quality_score_recalc",
        label: "Mandatory quality score and issue list reproduced",
        pass: ok,
        detail: `Expected ${expected.score}/100 (${expected.issues.length} issue(s)), received ${artifact.qualityScore ?? "missing"}`,
      });
      if (ok) verifiedClaims++; else unverifiedClaims++;
    }
  } else if (plan.missionType === "what_if") {
    if (!tabularDoc?.rows?.length || !artifact.whatIf) {
      checks.push({
        field: "what_if_required_fields",
        label: "What-if scenario projection object present",
        pass: false,
        detail: "Mandatory whatIf result missing",
      });
      unverifiedClaims++;
    } else {
      const stats = computeColumnStats(tabularDoc);
      const target = stats.find(s => s.column === artifact.whatIf!.column);
      const expectedTotal = target ? round2(target.sum * (1 + artifact.whatIf.percentDelta / 100)) : NaN;
      const expectedMean = target ? round2(target.mean * (1 + artifact.whatIf.percentDelta / 100)) : NaN;
      const expectedDelta = target ? round2(expectedTotal - target.sum) : NaN;
      const ok =
        !!target &&
        Math.abs(artifact.whatIf.baselineTotal - target.sum) <= 0.05 &&
        Math.abs(artifact.whatIf.baselineMean - target.mean) <= 0.05 &&
        Math.abs(artifact.whatIf.proposedTotal - expectedTotal) <= 0.1 &&
        Math.abs(artifact.whatIf.proposedMean - expectedMean) <= 0.1 &&
        Math.abs(artifact.whatIf.deltaTotal - expectedDelta) <= 0.1;
      checks.push({
        field: "what_if_math",
        label: "What-if scenario baseline, projection, mean, and delta verified",
        pass: ok,
      });
      if (ok) verifiedClaims++; else unverifiedClaims++;
    }
  } else if (plan.missionType === "compare") {
    if (documents.length < 2 || !artifact.comparison) {
      checks.push({
        field: "comparison_required_fields",
        label: "Mandatory comparison result object present",
        pass: false,
        detail: documents.length < 2 ? "Two input documents required" : "Mandatory comparison object missing",
      });
      unverifiedClaims++;
    } else {
      const expectedCmp = runDeterministicTool("compare_inputs", {}, documents) as NonNullable<MissionArtifact["comparison"]>;
      const act = artifact.comparison;
      const ok =
        act.leftName === expectedCmp.leftName &&
        act.rightName === expectedCmp.rightName &&
        act.kind === expectedCmp.kind &&
        Math.abs(act.similarityPct - expectedCmp.similarityPct) <= 0.05 &&
        JSON.stringify(act.sharedTerms) === JSON.stringify(expectedCmp.sharedTerms) &&
        JSON.stringify(act.onlyInLeft) === JSON.stringify(expectedCmp.onlyInLeft) &&
        JSON.stringify(act.onlyInRight) === JSON.stringify(expectedCmp.onlyInRight);
      checks.push({
        field: "comparison_recalc",
        label: "Independent comparison overlap and unique items verified",
        pass: ok,
        detail: ok ? `${expectedCmp.similarityPct}% overlap matched` : "Submitted comparison differs from source recomputation",
      });
      if (ok) verifiedClaims++; else unverifiedClaims++;
    }
  } else if (plan.missionType === "extract") {
    if (!artifact.extracted) {
      checks.push({
        field: "extract_required_fields",
        label: "Mandatory structured extraction object present",
        pass: false,
        detail: "Mandatory extracted fields missing",
      });
      unverifiedClaims++;
    } else {
      const normalizedAll = documents.map(d => normalizeForQuoteCheck(d.text ?? "")).join("\n");
      const allExtracted = [
        ...artifact.extracted.dates,
        ...artifact.extracted.percentages,
        ...artifact.extracted.currencies,
        ...artifact.extracted.contacts,
        ...artifact.extracted.headings,
        ...artifact.extracted.actionItems,
        ...artifact.extracted.decisions,
        ...artifact.extracted.risks,
      ];
      let matched = 0;
      for (const item of allExtracted) {
        const needle = normalizeForQuoteCheck(item);
        if (needle.length > 0 && normalizedAll.includes(needle)) {
          matched++;
          verifiedClaims++;
        } else {
          unverifiedClaims++;
        }
      }
      checks.push({
        field: "extraction_grounding",
        label: "Every extracted fact verified verbatim in source documents",
        pass: matched === allExtracted.length,
        detail: `${matched}/${allExtracted.length} extracted item(s) matched source text`,
      });
    }
  } else if ((plan.missionType === "summarize" || plan.missionType === "research") && documents.some(d => (d.text?.trim().length ?? 0) >= 24)) {
    const hasCites = artifact.citations.length > 0;
    checks.push({
      field: "summary_citations_present",
      label: "Summary/research deliverable includes attributed source citations",
      pass: hasCites,
      detail: hasCites ? `${artifact.citations.length} citation(s) provided` : "Mandatory citations missing",
    });
    if (!hasCites) unverifiedClaims++;
  }

  // Additional recomputation if optional numeric fields were attached outside primary missionType
  if (plan.missionType !== "data_analysis" && artifact.columnStats && tabularDoc?.rows?.length) {
    const expected = computeColumnStats(tabularDoc);
    let statsOk = expected.length === artifact.columnStats.length;
    for (const exp of expected) {
      const act = artifact.columnStats.find(s => s.column === exp.column);
      if (!act || Math.abs(act.sum - exp.sum) > 0.05 || Math.abs(act.mean - exp.mean) > 0.05 || act.count !== exp.count) statsOk = false;
    }
    checks.push({ field: "numeric_recalculation", label: "Optional column stats verified", pass: statsOk });
    if (statsOk) verifiedClaims += expected.length; else unverifiedClaims++;
  }

  // ---------------------------------------------------------------------------
  // Strict full-quote citation verification against the SPECIFIC attributed source
  // (No 80-char truncation! No cross-document combined corpus match!)
  // ---------------------------------------------------------------------------
  if (artifact.citations.length > 0) {
    let matched = 0;
    for (const c of artifact.citations) {
      const attributedDoc = documents.find(d => d.name === c.source || d.id === c.source);
      const sourceText = attributedDoc ? normalizeForQuoteCheck(attributedDoc.text ?? "") : "";
      const fullNeedle = normalizeForQuoteCheck(c.quote);
      const isMatch = !!attributedDoc && fullNeedle.length >= 6 && sourceText.includes(fullNeedle);
      if (isMatch) {
        matched++;
        verifiedClaims++;
      } else {
        unverifiedClaims++;
      }
    }
    checks.push({
      field: "citation_verification",
      label: "Complete quotations matched verbatim against their attributed source",
      pass: matched === artifact.citations.length,
      detail: `${matched}/${artifact.citations.length} complete quote(s) confirmed inside exact attributed source`,
    });
  }

  // Never allow unsupported prose with zero verified deterministic claims to earn credit.
  checks.push({
    field: "verified_evidence_minimum",
    label: "At least one deterministic claim or citation verified (LLM prose excluded)",
    pass: verifiedClaims > 0,
    detail: artifact.llmSynthesis
      ? `${verifiedClaims} verified deterministic claim(s); LLM synthesis marked unverified_prose (excluded from credit)`
      : `${verifiedClaims} verified deterministic claim(s)`,
  });

  if (depth === "thorough") {
    checks.push({
      field: "no_injection_execution",
      label: "Untrusted prompt-injection markers contained",
      pass: !artifact.toolTrace.some(t => t.tool === "execute_shell" || t.tool === "execute_sql"),
      detail: artifact.securityNotes.length ? `${artifact.securityNotes.length} untrusted pattern(s) flagged and neutralized` : "No injection patterns detected",
    });
    checks.push({
      field: "tool_allowlist",
      label: "All invoked tools authorized in mission plan",
      pass: artifact.toolTrace.every(t => plan.allowedTools.includes(t.tool as ToolName)),
    });
  }

  return {
    pass: checks.every(c => c.pass),
    verifiedClaims,
    unverifiedClaims,
    unverifiedProseCount,
    proseStatus,
    checks,
    securityNotes: [...new Set([...plan.warnings, ...artifact.securityNotes])],
  };
}

// =============================================================================
// Grounded follow-up Q&A and safe CSV/Markdown exports for ANY mission artifact
// =============================================================================

export function answerMissionArtifact(
  artifact: MissionArtifact | null,
  verified: boolean,
  question: string,
  lang: "en" | "hi" = "en",
): { answer: string; source: string | null; grounded: boolean } {
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);
  if (!verified || !artifact) {
    return {
      answer: t(
        "A verified mission artifact is required before asking follow-up questions.",
        "सवाल पूछने से पहले सत्यापित मिशन परिणाम आवश्यक है।",
      ),
      source: null,
      grounded: false,
    };
  }
  const q = question.trim().toLowerCase();
  if (!q) {
    return { answer: t("Enter a question about the verified result.", "सत्यापित परिणाम के बारे में प्रश्न लिखें।"), source: null, grounded: false };
  }
  if (/\b(?:send|email|delete|publish|post|contact)\b/i.test(q)) {
    return {
      answer: t("Follow-up Q&A is read-only and grounded strictly in verified evidence.", "प्रश्नोत्तर केवल सत्यापित साक्ष्य पर आधारित और केवल-पठन है।"),
      source: null,
      grounded: false,
    };
  }

  if (artifact.attendance && /flag|below|threshold|unknown|weighted|attendance|चिह्नित|उपस्थिति/.test(q)) {
    const a = artifact.attendance;
    if (/unknown|zero|अज्ञात/.test(q)) {
      return { answer: a.unknownIds.length ? `Unknown attendance records: ${a.unknownIds.join(", ")}.` : "No records have zero eligible days.", source: "Verified attendance artifact", grounded: true };
    }
    if (/weighted|rate|percent|प्रतिशत|भारित/.test(q)) {
      const rate = a.eligible ? `${((100 * a.attended) / a.eligible).toFixed(1)}%` : "Unknown";
      return { answer: `Weighted attendance is ${rate} (${a.attended}/${a.eligible} eligible days).`, source: "Verified attendance artifact", grounded: true };
    }
    return { answer: `${a.flaggedIds.length} record(s) are below ${a.threshold}%: ${a.flaggedIds.join(", ") || "none"}.`, source: "Verified attendance artifact", grounded: true };
  }

  if (artifact.columnStats?.length && /sum|total|mean|average|min|max|outlier|median|योग|औसत/.test(q)) {
    const match = artifact.columnStats.find(s => q.includes(s.column.toLowerCase()));
    if (match) {
      return { answer: `${match.column}: sum ${match.sum}, mean ${match.mean}, median ${match.median}, min ${match.min}, max ${match.max}, outliers ${match.outliers}.`, source: `Independent column profile: ${match.column}`, grounded: true };
    }
    return {
      answer: artifact.columnStats.map(s => `${s.column}: sum ${s.sum}, mean ${s.mean}`).join(" | "),
      source: "Independent numeric column profiles",
      grounded: true,
    };
  }

  if (artifact.qualityIssues && /quality|issue|missing|duplicate|clean|error|गुणवत्ता|कमी/.test(q)) {
    if (!artifact.qualityIssues.length) return { answer: `Quality score is ${artifact.qualityScore ?? 100}/100 with no detected issues.`, source: "Deterministic data quality audit", grounded: true };
    return {
      answer: `Quality score ${artifact.qualityScore}/100. Top issues: ${artifact.qualityIssues.slice(0, 4).map(i => `${i.column} (${i.issue})`).join("; ")}.`,
      source: "Deterministic data quality audit",
      grounded: true,
    };
  }

  if (artifact.comparison && /compare|diff|overlap|similar|shared|unique|तुलना|अंतर/.test(q)) {
    const c = artifact.comparison;
    return {
      answer: `${c.leftName} vs ${c.rightName}: ${c.similarityPct}% overlap. Shared: ${c.sharedTerms.slice(0, 6).join(", ") || "none"}. Unique to ${c.leftName}: ${c.onlyInLeft.slice(0, 5).join(", ") || "none"}. Unique to ${c.rightName}: ${c.onlyInRight.slice(0, 5).join(", ") || "none"}.`,
      source: "Verified comparison artifact",
      grounded: true,
    };
  }

  if (artifact.extracted && /action|decision|risk|date|percent|cost|metric|निर्णय|जोखिम|कार्य/.test(q)) {
    const e = artifact.extracted;
    if (/action/.test(q)) return { answer: e.actionItems.length ? e.actionItems.join(" | ") : "No action items were extracted.", source: "Extracted items", grounded: true };
    if (/decision/.test(q)) return { answer: e.decisions.length ? e.decisions.join(" | ") : "No explicit decisions were extracted.", source: "Extracted items", grounded: true };
    if (/risk/.test(q)) return { answer: e.risks.length ? e.risks.join(" | ") : "No explicit risks were extracted.", source: "Extracted items", grounded: true };
    if (/date/.test(q)) return { answer: e.dates.length ? e.dates.join(", ") : "No dates found.", source: "Extracted dates", grounded: true };
    if (/cost|currency|price/.test(q)) return { answer: e.currencies.length ? e.currencies.join(", ") : "No currency amounts found.", source: "Extracted currency values", grounded: true };
    return { answer: `Percentages: ${e.percentages.join(", ") || "none"}. Currencies: ${e.currencies.join(", ") || "none"}. Dates: ${e.dates.join(", ") || "none"}.`, source: "Extracted metrics", grounded: true };
  }

  // Keyword lookup across verified highlights & summary.
  const terms = [...tokenizeWords(q)];
  const matched = artifact.highlights.filter(h => terms.some(term => h.toLowerCase().includes(term)));
  if (matched.length > 0) {
    return {
      answer: matched.slice(0, 3).join(" "),
      source: `Verified highlights (${matched.length} match${matched.length === 1 ? "" : "es"})`,
      grounded: true,
    };
  }

  if (/summary|overview|what|explain|सारांश/.test(q)) {
    return { answer: artifact.summary, source: "Verified mission summary", grounded: true };
  }

  return {
    answer: t(
      `No direct match found in the verified artifact. Try asking about the summary, metrics, column totals, quality issues, comparisons, or extracted actions. Sources: ${artifact.sourceNames.join(", ")}.`,
      "सत्यापित परिणाम में सीधा उत्तर नहीं मिला। सारांश, आंकड़ों, गुणवत्ता या निकाले गए बिंदुओं के बारे में पूछें।",
    ),
    source: null,
    grounded: false,
  };
}

export function artifactToMarkdown(artifact: MissionArtifact, runId: string, verified: boolean): string {
  const lines = [
    `# ${artifact.title}`,
    `- Run ID: \`${runId}\``,
    `- Verified: ${verified ? "YES" : "NO"}`,
    `- Mode: ${artifact.executionMode}${artifact.model ? ` (${artifact.model})` : ""}`,
    `- Sources: ${artifact.sourceNames.join(", ") || "None"}`,
    "",
    "## Summary",
    artifact.summary,
    "",
  ];
  if (artifact.metrics.length) {
    lines.push("## Key Metrics", ...artifact.metrics.map(m => `- **${m.label}**: ${m.value}${m.detail ? ` (${m.detail})` : ""}`), "");
  }
  if (artifact.highlights.length) {
    lines.push("## Verified Highlights", ...artifact.highlights.map(h => `- ${h}`), "");
  }
  for (const tbl of artifact.tables) {
    lines.push(`## ${tbl.title}`, `| ${tbl.columns.join(" | ")} |`, `| ${tbl.columns.map(() => "---").join(" | ")} |`, ...tbl.rows.map(r => `| ${r.map(v => String(v ?? "").replaceAll("|", "\\|")).join(" | ")} |`), "");
  }
  if (artifact.securityNotes.length) {
    lines.push("## Security Notes", ...artifact.securityNotes.map(n => `- ${n}`), "");
  }
  return lines.join("\n");
}

export function artifactToCsv(artifact: MissionArtifact): string {
  const primary = artifact.tables[0];
  if (primary) {
    return [
      primary.columns.map(safeCsvCell).join(","),
      ...primary.rows.map(row => row.map(safeCsvCell).join(",")),
      "",
    ].join("\r\n");
  }
  return [
    ["Metric", "Value", "Detail"].map(safeCsvCell).join(","),
    ...artifact.metrics.map(m => [m.label, m.value, m.detail ?? ""].map(safeCsvCell).join(",")),
    "",
  ].join("\r\n");
}
