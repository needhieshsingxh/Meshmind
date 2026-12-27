import "server-only";
import { effectiveOrigin, validOrigin, validateBackendConfig, type ConfigIssue } from "@/domain/backend-config";

export class ApiError extends Error {
  constructor(public status: number, public code: string, public configIssues?: readonly ConfigIssue[]) { super(code); }
}
export function configuredOrigin() {
  const origin = effectiveOrigin(process.env, process.env.NODE_ENV);
  return origin && validOrigin(origin, process.env.NODE_ENV) ? origin : undefined;
}
export function requireBackendConfig() {
  const result = validateBackendConfig(process.env, process.env.NODE_ENV);
  if (!result.ok) {
    // Log variable names only, never raw values or a validation exception containing input.
    console.warn("Meshmind configuration invalid:", result.issues.map(issue => issue.variable).join(", "));
    throw new ApiError(503, "backend_not_configured", result.issues);
  }
  return result.data;
}
