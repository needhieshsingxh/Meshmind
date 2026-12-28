import { describe, it, expect } from "vitest";
import { readAttendanceInput, sourceRows, customerDatasetVersion, productAccountInput } from "../src/domain/product";
import { missionInputSchema } from "../src/domain/mission";
import { analyzeAttendance } from "../src/domain/attendance";
import { attendanceFixture, fixtureVersion } from "../src/fixtures/attendance";

const rows = [{ id: "S-001", attended: 3, eligible: 10 }, { id: "S-002", attended: 9, eligible: 10 }];

describe("customer data boundary", () => {
  it("imports real pseudonymous CSV and JSON without substituting sample rows", () => {
    expect(readAttendanceInput("id,attended,eligible\nS-001,3,10\nS-002,9,10")).toEqual(rows);
    expect(readAttendanceInput(JSON.stringify(rows))).toEqual(rows);
    expect(analyzeAttendance(sourceRows({ fixtureVersion: customerDatasetVersion, sourceRows: rows }, attendanceFixture, fixtureVersion), 75).attended).toBe(12);
  });
  it("rejects names, spreadsheet formulas, duplicates, extra columns and impossible totals", () => {
    for (const bad of ["id,attended,eligible\nAlice,2,3", "id,attended,eligible\n=1,2,3", "id,attended,eligible\nS-001,9,3", "id,attended,eligible\nS-001,1,3\nS-001,2,3", "id,attended,eligible,email\nS-001,1,2,x"]) {
      expect(() => readAttendanceInput(bad)).toThrow();
    }
  });
  it("keeps attacks synthetic and requires consent for external customer rows", () => {
    expect(missionInputSchema.safeParse({ scenario: "bad-work", sourceRows: rows }).success).toBe(false);
    expect(missionInputSchema.safeParse({ mode: "live", sourceRows: rows }).success).toBe(false);
    expect(missionInputSchema.safeParse({ mode: "live", sourceRows: rows, externalConsent: true }).success).toBe(true);
    expect(() => sourceRows({ fixtureVersion: fixtureVersion, sourceRows: rows }, attendanceFixture, fixtureVersion)).toThrow();
    expect(() => sourceRows({ fixtureVersion: customerDatasetVersion }, attendanceFixture, fixtureVersion)).toThrow();
  });
  it("requires fullName on signup and rejects reserved synthetic aliases or weak passwords", () => {
    expect(productAccountInput.safeParse({ action: "signup", fullName: "Ada Lovelace", email: "demo@example.invalid", password: "Strong-test-password" }).success).toBe(false);
    expect(productAccountInput.safeParse({ action: "signup", fullName: "Ada Lovelace", email: "person@example.com", password: "short" }).success).toBe(false);
    expect(productAccountInput.safeParse({ action: "signup", email: "person@example.com", password: "Strong-test-password" }).success).toBe(false);
    expect(productAccountInput.safeParse({ action: "signup", fullName: "Ada Lovelace", email: "person@example.com", password: "Strong-test-password" }).success).toBe(true);
    expect(productAccountInput.safeParse({ action: "recover", email: "person@example.com" }).success).toBe(true);
  });
});
