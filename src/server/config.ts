import "server-only";
import { z } from "zod";

export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
export function configuredOrigin() {
  return process.env.APP_ORIGIN || (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined);
}
export function requireBackendConfig() {
  const data = z.object({
    databaseUrl: z.string().min(1),
    accessCode: z.string().min(16).max(256),
    keySecret: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    origin: z.string().url(),
  }).safeParse({
    databaseUrl: process.env.DATABASE_URL, accessCode: process.env.DEMO_ACCESS_CODE,
    keySecret: process.env.AGENT_KEY_SECRET, origin: configuredOrigin(),
  });
  if (!data.success) throw new ApiError(503, "backend_not_configured");
  const { origin } = data.data;
  const parsed = new URL(origin);
  if (parsed.origin !== origin || (process.env.NODE_ENV === "production" && parsed.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(parsed.hostname))) throw new ApiError(503, "backend_not_configured");
  return data.data;
}
