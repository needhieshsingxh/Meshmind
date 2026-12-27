import { describe, expect, it } from "vitest";
import { answerVerifiedReport, compareThresholds, inspection, parseAttendanceCommand } from "../src/domain/customer-tools";
import { analyzeAttendance } from "../src/domain/attendance";
import { attendanceFixture } from "../src/fixtures/attendance";
describe("bounded customer tools",()=>{
  it("parses English and Hindi attendance commands",()=>{
    expect(parseAttendanceCommand("Analyze attendance below 80%",75)).toEqual({ok:true,threshold:80});
    expect(parseAttendanceCommand("उपस्थिति ७५ प्रतिशत से कम",80)).toEqual({ok:true,threshold:75});
    expect(parseAttendanceCommand("Email all students",75).ok).toBe(false);
    expect(parseAttendanceCommand("Email the attendance report",75).ok).toBe(false);
    expect(parseAttendanceCommand("Attendance above 80%",75).ok).toBe(false);
    expect(parseAttendanceCommand("Analyze attendance below eighty-five percent",75)).toEqual({ok:true,threshold:85});
    expect(parseAttendanceCommand("Attendance under sixty",75)).toEqual({ok:true,threshold:60});
    expect(parseAttendanceCommand("उपस्थिति पचहत्तर प्रतिशत से कम",80)).toEqual({ok:true,threshold:75});
    expect(parseAttendanceCommand("Attendance below unknown percent",75).ok).toBe(false);
    expect(parseAttendanceCommand("Attendance -3%",75).ok).toBe(false);
    expect(parseAttendanceCommand("Attendance 75% or 80%",75).ok).toBe(false);
  });
  it("detects the unknown fixture record and rejects invalid rows",()=>{
    expect(inspection(attendanceFixture)).toMatchObject({valid:true,unknown:["S-004"]});
    expect(inspection([{id:"S-001",attended:4,eligible:2}]).valid).toBe(false);
    expect(inspection([attendanceFixture[0],attendanceFixture[0]]).valid).toBe(false);
  });
  it("computes threshold comparison without changing original results",()=>{
    const comparison=compareThresholds(attendanceFixture,75,80);
    expect(comparison.baseline.flaggedIds).toHaveLength(3);
    expect(comparison.added).toEqual(["S-002"]);
    expect(comparison.proposed.unknownIds).toEqual(["S-004"]);
  });
  it("answers only from verified evidence",()=>{
    const report=analyzeAttendance(attendanceFixture);
    expect(answerVerifiedReport(report,false,"Which students are flagged?").source).toBeNull();
    expect(answerVerifiedReport(report,true,"Weighted attendance?").answer).toContain("77.5%");
    expect(answerVerifiedReport(report,true,"Which are unknown?").answer).toContain("S-004");
    expect(answerVerifiedReport(report,true,"Send emails").source).toBeNull();
    expect(answerVerifiedReport(report,true,"भारित उपस्थिति कितनी है?","hi").answer).toContain("77.5% भारित उपस्थिति");
  });
});
