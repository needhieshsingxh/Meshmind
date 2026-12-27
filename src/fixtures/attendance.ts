import type { AttendanceRow } from "../domain/attendance";

// Made-up IDs and numbers; no real student records.
export const attendanceFixture: readonly AttendanceRow[] = [
  { id: "S-001", attended: 11, eligible: 20 },
  { id: "S-002", attended: 15, eligible: 20 },
  { id: "S-003", attended: 18, eligible: 20 },
  { id: "S-004", attended: 0, eligible: 0 },
  { id: "S-005", attended: 14, eligible: 20 },
  { id: "S-006", attended: 19, eligible: 20 },
  { id: "S-007", attended: 9, eligible: 10 },
  { id: "S-008", attended: 7, eligible: 10 },
];
export const fixtureVersion = "attendance-v1";
