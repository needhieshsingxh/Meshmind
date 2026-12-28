/** Config validator shared by the server and local CLI. Never include values in issues. */
export type ConfigVariable = "DATABASE_URL" | "DEMO_ACCESS_CODE" | "AGENT_KEY_SECRET" | "APP_ORIGIN";
export type ConfigIssue = { variable: ConfigVariable; message: string };
export type BackendConfig = { databaseUrl: string; accessCode: string; keySecret: string; origin: string };
export function effectiveOrigin(env: Record<string, string | undefined>, mode?: string) {
  const raw = env.APP_ORIGIN?.trim()
    || (env.VERCEL_ENV === "production" ? "https://meshmind-one.vercel.app" : undefined)
    || (mode === "development" ? "http://localhost:3000" : undefined);
  if (!raw) return undefined;
  return env.VERCEL_ENV === "production" ? raw.replace(/\/+$/, "") : raw;
}
function validDatabaseUrl(value: string) {
  try {
    const url = new URL(value);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || !url.username || !url.password || !url.pathname || url.pathname === "/" || url.hash) return false;
    return !/^\[(?:your|password).*\]$/i.test(decodeURIComponent(url.password));
  } catch { return false; }
}
function validKey(value: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  const bytes = Buffer.from(value, "base64url");
  return bytes.length === 32 && bytes.toString("base64url") === value;
}
export function validOrigin(origin: string, mode?: string) {
  try {
    const parsed = new URL(origin);
    return ["http:", "https:"].includes(parsed.protocol) && parsed.origin === origin
      && (mode !== "production" || parsed.protocol === "https:" || ["localhost", "127.0.0.1"].includes(parsed.hostname));
  } catch { return false; }
}
export function validateBackendConfig(env: Record<string, string | undefined>, mode?: string):
  { ok: true; data: BackendConfig } | { ok: false; issues: ConfigIssue[] } {
  const databaseUrl = env.DATABASE_URL ?? "";
  const accessCode = env.DEMO_ACCESS_CODE ?? "";
  const keySecret = env.AGENT_KEY_SECRET ?? "";
  const origin = effectiveOrigin(env, mode) ?? "";
  const issues: ConfigIssue[] = [];
  if (!validDatabaseUrl(databaseUrl)) issues.push({ variable: "DATABASE_URL", message: "Set the PostgreSQL transaction-pooler URL with the actual URL-encoded password." });
  if (accessCode.length < 16 || accessCode.length > 256) issues.push({ variable: "DEMO_ACCESS_CODE", message: "Choose a secret between 16 and 256 characters." });
  if (!validKey(keySecret) || keySecret === accessCode) issues.push({ variable: "AGENT_KEY_SECRET", message: "Generate 32 random bytes as base64url (exactly 43 characters); do not reuse the access code." });
  if (!validOrigin(origin, mode)) issues.push({ variable: "APP_ORIGIN", message: "Set the exact site origin, e.g. http://localhost:3000, without a trailing slash." });
  return issues.length ? { ok: false, issues } : { ok: true, data: { databaseUrl, accessCode, keySecret, origin } };
}
