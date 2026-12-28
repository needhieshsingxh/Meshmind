import { z } from "zod";
import { validateDataset, type AttendanceRow } from "./attendance";

export const customerDatasetVersion = "customer-attendance-v1";
export const productAccountInput = z.object({
  action: z.enum(["signup", "login"]),
  email: z.email().max(254).transform(value => value.toLowerCase()),
  password: z.string().min(12).max(128),
}).strict().refine(value => !value.email.endsWith("@example.invalid"), "Use an email you control");
export function productAuthSettings(env: Record<string, string | undefined>) {
  const url = env.SUPABASE_AUTH_URL ?? "", publishable = env.SUPABASE_AUTH_PUBLISHABLE_KEY ?? "";
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url) || !/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(publishable)) return null;
  return { url, publishable };
}
// Deliberately narrow CSV format: no names, emails, formula cells or free text.
export function readAttendanceInput(text: string): AttendanceRow[] {
  if (text.length > 24_000) throw new Error("File is too large. Import up to 100 rows.");
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (trimmed.startsWith("[")) return validateDataset(JSON.parse(trimmed));
  const lines = trimmed.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.shift()?.toLowerCase().replaceAll(" ", "") !== "id,attended,eligible") throw new Error("Use the CSV header id,attended,eligible.");
  const rows = lines.map(line => {
    const parts = line.split(",").map(value => value.trim());
    if (parts.length !== 3 || !/^\d{1,3}$/.test(parts[1]) || !/^\d{1,3}$/.test(parts[2])) throw new Error("Each row must contain a pseudonymous S-001 style ID and two whole numbers.");
    return { id: parts[0], attended: Number(parts[1]), eligible: Number(parts[2]) };
  });
  return validateDataset(rows);
}
export function sourceRows(run: { fixtureVersion: string; sourceRows?: unknown }, fixture: readonly AttendanceRow[], fixtureVersion: string): AttendanceRow[] {
  if (run.fixtureVersion === fixtureVersion && (run.sourceRows === null || run.sourceRows === undefined)) return validateDataset(fixture);
  if (run.fixtureVersion !== customerDatasetVersion) throw new Error("Unknown attendance source");
  return validateDataset(run.sourceRows);
}
