import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { validateBackendConfig } from "../src/domain/backend-config";

const valid = {
  DATABASE_URL: "postgresql://demo:synthetic-password@localhost:5432/test?sslmode=require",
  DEMO_ACCESS_CODE: "synthetic-test-code&*12345",
  AGENT_KEY_SECRET: randomBytes(32).toString("base64url"),
  APP_ORIGIN: "http://localhost:3000",
};
describe("backend configuration diagnostics", () => {
  it("accepts special characters in an access code and a valid generated encryption key", () => {
    expect(validateBackendConfig(valid, "development").ok).toBe(true);
  });
  it("reports missing or malformed fields separately without ever echoing values", () => {
    const result = validateBackendConfig({ ...valid, DATABASE_URL: "", AGENT_KEY_SECRET: "incorrect-private-value", APP_ORIGIN: "http://localhost:3000/" }, "development");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map(i => i.variable)).toEqual(["DATABASE_URL", "AGENT_KEY_SECRET", "APP_ORIGIN"]);
      expect(JSON.stringify(result)).not.toContain("incorrect-private-value");
      expect(JSON.stringify(result)).not.toContain(valid.DEMO_ACCESS_CODE);
    }
  });
  it("rejects non-Postgres connection strings and placeholder passwords", () => {
    for (const DATABASE_URL of ["mongodb://host/test", "postgresql://demo:[YOUR-PASSWORD]@host/test", "postgresql://demo:password#oops@host/test"]) {
      expect(validateBackendConfig({ ...valid, DATABASE_URL }, "development").ok).toBe(false);
    }
  });
  it("requires a canonical 32-byte base64url encryption key and a proper origin", () => {
    expect(validateBackendConfig({ ...valid, AGENT_KEY_SECRET: "x".repeat(43) }, "development").ok).toBe(false);
    expect(validateBackendConfig({ ...valid, APP_ORIGIN: "http://example.com" }, "production").ok).toBe(false);
    expect(validateBackendConfig({ ...valid, APP_ORIGIN: undefined }, "development").ok).toBe(true);
  });
  it("does not require Groq or direct migration credentials in fixture mode", () => {
    expect(validateBackendConfig(valid, "development").ok).toBe(true);
  });
});
