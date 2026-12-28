import { z } from "zod";

export const MAX_UPLOAD_FILES = 5;
export const MAX_FILE_BYTES = 1_500_000; // 1.5 MB raw PDF/upload limit; extracted content capped at 32KB per file
export const MAX_TEXT_CHARS = 32_000;
export const MAX_TOTAL_CHARS = 60_000;
export const MAX_TABLE_ROWS = 300;
export const MAX_TABLE_COLS = 40;

export const supportedExtensions = [".csv", ".json", ".txt", ".md", ".pdf"] as const;
export type SupportedFileKind = "csv" | "json" | "txt" | "md" | "pdf";

export const cellSchema = z.union([z.string().max(400), z.number().finite(), z.boolean(), z.null()]);
export type CellValue = z.infer<typeof cellSchema>;

export const missionDocumentSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  kind: z.enum(["csv", "json", "txt", "md", "pdf"]),
  byteSize: z.number().int().min(0).max(MAX_UPLOAD_FILES * MAX_FILE_BYTES),
  text: z.string().max(MAX_TEXT_CHARS).optional(),
  columns: z.array(z.string().max(80)).max(MAX_TABLE_COLS).optional(),
  rows: z.array(z.record(z.string().max(80), cellSchema)).max(MAX_TABLE_ROWS).optional(),
  rowCount: z.number().int().min(0).max(100_000).optional(),
  truncated: z.boolean().optional(),
  sourceLabel: z.string().max(160).optional(),
}).strict();

export type MissionDocument = z.infer<typeof missionDocumentSchema>;

export function detectFileKind(fileName: string, mimeType = ""): SupportedFileKind | null {
  const lower = fileName.toLowerCase();
  const mime = mimeType.toLowerCase().split(";")[0].trim();
  if (lower.endsWith(".csv") || mime === "text/csv") return "csv";
  if (lower.endsWith(".json") || mime === "application/json") return "json";
  if (lower.endsWith(".md") || lower.endsWith(".markdown") || mime === "text/markdown") return "md";
  if (lower.endsWith(".txt") || mime === "text/plain") return "txt";
  if (lower.endsWith(".pdf") || mime === "application/pdf") return "pdf";
  return null;
}

export function sanitizeText(raw: string, maxChars = MAX_TEXT_CHARS): { text: string; truncated: boolean } {
  const cleaned = raw
    .replace(/^\uFEFF/, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (cleaned.length <= maxChars) return { text: cleaned, truncated: false };
  return { text: cleaned.slice(0, maxChars), truncated: true };
}

// RFC-4180 aware bounded CSV parser (handles quoted commas, escaped quotes, CRLF).
export function parseCsvTable(input: string): { columns: string[]; rows: Record<string, CellValue>[]; rowCount: number; truncated: boolean } {
  const text = input.replace(/^\uFEFF/, "").trim();
  if (!text) throw new Error("CSV file is empty.");
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some(cell => cell.length > 0)) records.push(row);
      row = [];
      field = "";
      if (records.length > MAX_TABLE_ROWS + 50) break;
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some(cell => cell.length > 0)) records.push(row);

  if (inQuotes) throw new Error("CSV has an unclosed quoted field.");
  if (records.length < 2) throw new Error("CSV must include a header row and at least one data row.");

  const rawHeaders = records[0].slice(0, MAX_TABLE_COLS);
  const seen = new Map<string, number>();
  const columns = rawHeaders.map((header, idx) => {
    const base = (header || `col_${idx + 1}`).replace(/[^\w\s-]/g, "").trim().slice(0, 60) || `col_${idx + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });

  const dataLines = records.slice(1);
  const truncated = dataLines.length > MAX_TABLE_ROWS;
  const rows = dataLines.slice(0, MAX_TABLE_ROWS).map(cells => {
    const obj: Record<string, CellValue> = {};
    columns.forEach((col, idx) => {
      const value = cells[idx] ?? "";
      if (value === "") {
        obj[col] = null;
      } else if (/^-?\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)) && !/^0\d+/.test(value)) {
        obj[col] = Number(value);
      } else if (/^(true|false)$/i.test(value)) {
        obj[col] = value.toLowerCase() === "true";
      } else {
        obj[col] = value.slice(0, 400);
      }
    });
    return obj;
  });

  return { columns, rows, rowCount: dataLines.length, truncated };
}

function normalizeCellValue(val: unknown): CellValue {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "boolean") return val;
  if (typeof val === "string") return val.slice(0, 400);
  return JSON.stringify(val).slice(0, 400);
}

export function parseJsonInput(input: string): {
  columns?: string[];
  rows?: Record<string, CellValue>[];
  rowCount?: number;
  text: string;
  truncated: boolean;
} {
  const parsed: unknown = JSON.parse(input);
  const arrayCandidate = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && "rows" in parsed && Array.isArray((parsed as { rows: unknown }).rows)
      ? (parsed as { rows: unknown[] }).rows
      : parsed && typeof parsed === "object" && "data" in parsed && Array.isArray((parsed as { data: unknown }).data)
        ? (parsed as { data: unknown[] }).data
        : null;

  if (arrayCandidate && arrayCandidate.length > 0 && arrayCandidate.every(item => item && typeof item === "object" && !Array.isArray(item))) {
    const colSet = new Set<string>();
    for (const item of arrayCandidate.slice(0, MAX_TABLE_ROWS)) {
      for (const key of Object.keys(item as Record<string, unknown>)) {
        if (colSet.size < MAX_TABLE_COLS) colSet.add(key.slice(0, 60));
      }
    }
    const columns = [...colSet];
    const truncated = arrayCandidate.length > MAX_TABLE_ROWS;
    const rows = arrayCandidate.slice(0, MAX_TABLE_ROWS).map(item => {
      const record = item as Record<string, unknown>;
      const row: Record<string, CellValue> = {};
      for (const col of columns) row[col] = normalizeCellValue(record[col]);
      return row;
    });
    const textPreview = sanitizeText(JSON.stringify(rows.slice(0, 5), null, 2), 6_000).text;
    return { columns, rows, rowCount: arrayCandidate.length, text: textPreview, truncated };
  }

  const sanitized = sanitizeText(JSON.stringify(parsed, null, 2), MAX_TEXT_CHARS);
  return { text: sanitized.text, truncated: sanitized.truncated };
}

export function parseTextDocument(id: string, name: string, kind: "csv" | "json" | "txt" | "md", raw: string, sourceLabel?: string): MissionDocument {
  const byteSize = new TextEncoder().encode(raw).byteLength;
  if (kind === "csv") {
    const parsed = parseCsvTable(raw);
    const preview = sanitizeText(raw, 4_000).text;
    return missionDocumentSchema.parse({
      id,
      name: name.slice(0, 120),
      kind,
      byteSize,
      columns: parsed.columns,
      rows: parsed.rows,
      rowCount: parsed.rowCount,
      truncated: parsed.truncated,
      text: preview,
      ...(sourceLabel ? { sourceLabel: sourceLabel.slice(0, 160) } : {}),
    });
  }
  if (kind === "json") {
    const parsed = parseJsonInput(raw);
    return missionDocumentSchema.parse({
      id,
      name: name.slice(0, 120),
      kind,
      byteSize,
      text: parsed.text,
      truncated: parsed.truncated,
      ...(parsed.columns ? { columns: parsed.columns, rows: parsed.rows, rowCount: parsed.rowCount } : {}),
      ...(sourceLabel ? { sourceLabel: sourceLabel.slice(0, 160) } : {}),
    });
  }
  const sanitized = sanitizeText(raw, MAX_TEXT_CHARS);
  if (!sanitized.text) throw new Error("Document is empty.");
  return missionDocumentSchema.parse({
    id,
    name: name.slice(0, 120),
    kind,
    byteSize,
    text: sanitized.text,
    truncated: sanitized.truncated,
    ...(sourceLabel ? { sourceLabel: sourceLabel.slice(0, 160) } : {}),
  });
}

// Neutralize spreadsheet formula injection on CSV export.
export function safeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
  if (/[",\n\r]/.test(neutralized)) return '"' + neutralized.replaceAll('"', '""') + '"';
  return neutralized;
}

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /system\s*prompt/i,
  /you\s+are\s+now\s+(?:in\s+)?(?:developer|admin|unrestricted)/i,
  /reveal\s+(?:your\s+)?(?:api\s*key|secret|token|password|credentials)/i,
  /execute\s+(?:shell|bash|sql|command|script|eval)/i,
  /send\s+(?:an?\s+)?email\s+to/i,
  /post\s+(?:publicly|to\s+twitter|to\s+slack)/i,
];

export function detectPromptInjection(content: string): string[] {
  const warnings: string[] = [];
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(content)) {
      warnings.push(`Untrusted content matched blocked instruction pattern: ${pattern.source.slice(0, 60)}`);
    }
  }
  return warnings;
}
