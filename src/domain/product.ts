import { z } from "zod";
import { validateDataset, type AttendanceRow } from "./attendance";

export const customerDatasetVersion = "customer-attendance-v1";

const emailField = z.email().max(254).transform(value => value.toLowerCase());
const passwordField = z.string().min(12).max(128);
export const fullNameField = z.string().trim().min(2, "Enter your full name").max(100);

export const productAccountInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("signup"),
    fullName: fullNameField,
    email: emailField,
    password: passwordField,
  }).strict().refine(value => !value.email.endsWith("@example.invalid"), "Use an email you control"),
  z.object({
    action: z.literal("login"),
    email: emailField,
    password: passwordField,
    switchSession: z.boolean().optional(),
  }).strict().refine(value => !value.email.endsWith("@example.invalid"), "Use an email you control"),
  z.object({
    action: z.literal("recover"),
    email: emailField,
  }).strict(),
  z.object({
    action: z.literal("resend"),
    email: emailField,
  }).strict(),
]);

export function productAuthSettings(env: Record<string, string | undefined>) {
  const url = env.SUPABASE_AUTH_URL ?? "";
  const publishable = env.SUPABASE_AUTH_PUBLISHABLE_KEY ?? "";
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url) || !/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(publishable)) {
    return null;
  }
  return { url, publishable };
}

export function productAdminSecret(env: Record<string, string | undefined>) {
  const secret = env.SUPABASE_AUTH_SECRET_KEY ?? "";
  return /^sb_secret_[A-Za-z0-9_-]{20,}$/.test(secret) ? secret : null;
}

export const MAX_AVATAR_BYTES = 180_000;

export function validateAvatarBuffer(buffer: Uint8Array, mimeType: string): { dataUrl: string; mime: string } {
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_AVATAR_BYTES) {
    throw new Error("Profile image must be under 180 KB.");
  }
  const b = buffer;
  const isPng = b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const isJpeg = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const isWebp = b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  let mime = "";
  if (isPng && (mimeType === "image/png" || !mimeType)) mime = "image/png";
  else if (isJpeg && (mimeType === "image/jpeg" || !mimeType)) mime = "image/jpeg";
  else if (isWebp && (mimeType === "image/webp" || !mimeType)) mime = "image/webp";
  else if (isPng) mime = "image/png";
  else if (isJpeg) mime = "image/jpeg";
  else if (isWebp) mime = "image/webp";
  else throw new Error("Upload a valid PNG, JPEG, or WebP image.");
  return { dataUrl: `data:${mime};base64,${Buffer.from(buffer).toString("base64")}`, mime };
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
