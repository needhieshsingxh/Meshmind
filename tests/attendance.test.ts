import { describe, expect, it } from "vitest";
import { analyzeAttendance, verifyAttendance, validateDataset } from "../src/domain/attendance";
import { attendanceFixture } from "../src/fixtures/attendance";

describe("attendance evidence", () => {
  it("identifies precisely below 75%, includes exactly 75%, and treats zero as unknown", () => {
    const rows = [
      { id: "S-001", attended: 2, eligible: 3 },
      { id: "S-002", attended: 3, eligible: 4 },
      { id: "S-003", attended: 0, eligible: 0 },
    ];
    const report = analyzeAttendance(rows);
    expect(report).toEqual({
      threshold: 75, students: 3, attended: 5, eligible: 7,
      flaggedIds: ["S-001"], unknownIds: ["S-003"],
    });
    expect(verifyAttendance(rows, report).pass).toBe(true);
  });
  it("rejects invented IDs, wrong denominators and exact-threshold misclassification", () => {
    const report = analyzeAttendance(attendanceFixture);
    expect(verifyAttendance(attendanceFixture, { ...report, eligible: report.eligible + 1 }).pass).toBe(false);
    expect(verifyAttendance(attendanceFixture, { ...report, flaggedIds: ["S-999"] }).pass).toBe(false);
    expect(verifyAttendance(attendanceFixture, { ...report, flaggedIds: [...report.flaggedIds, "S-002"] }).pass).toBe(false);
  });
  it("rejects duplicate IDs, impossible counts, and noninteger attendance", () => {
    const a = { id: "S-001", attended: 1, eligible: 2 };
    expect(() => validateDataset([a, a])).toThrow();
    expect(() => validateDataset([{ ...a, attended: 3 }])).toThrow();
    expect(() => validateDataset([{ ...a, attended: 0.5 }])).toThrow();
  });
  it("reports absent denominators and validates strict structured evidence", () => {
    const rows = [{ id: "S-001", attended: 0, eligible: 0 }];
    expect(analyzeAttendance(rows)).toMatchObject({ eligible: 0, unknownIds: ["S-001"], flaggedIds: [] });
    expect(verifyAttendance(rows, { ...analyzeAttendance(rows), extra: "claim" }).pass).toBe(false);
  });
});
