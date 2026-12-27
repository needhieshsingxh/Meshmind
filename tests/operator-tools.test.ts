import { describe, it, expect } from "vitest";
import { previewMissionReadiness, buildDecisionPacket, decisionCsv } from "../src/domain/operator-tools";
import { agentFixture } from "../src/fixtures/agents";
import { attendanceFixture, fixtureVersion } from "../src/fixtures/attendance";
import { analyzeAttendance, verifyAttendance } from "../src/domain/attendance";

const report=analyzeAttendance(attendanceFixture,75);
const verified=verifyAttendance(attendanceFixture,report,75,"standard");
const run={id:"a8bf87e3-abe9-4fc4-97f3-5c842cf07bf2",state:"COMPLETED",scenario:"normal",fixtureVersion,mode:"fixture",threshold:75,depth:"standard",report,verification:verified};
describe("operator readiness",()=>{
  it("uses real eligibility, excludes disabled workers, and does not require a live key in fixture mode",()=>{
    const result=previewMissionReadiness(agentFixture,"fixture",false);
    expect(result.ready).toBe(true);
    expect(result.roles.map(role=>role.eligible)).toEqual([1,2,2]);
  });
  it("explains the role blocker after revoking access and recovers on restoration",()=>{
    const revoked=agentFixture.map(agent=>agent.capabilities.includes("verify")?{...agent,enabled:false}:agent);
    const result=previewMissionReadiness(revoked,"fixture",true);
    expect(result.ready).toBe(false);
    expect(result.roles.find(role=>role.role==="verifier")?.eligible).toBe(0);
    expect(previewMissionReadiness(agentFixture,"fixture",true).ready).toBe(true);
  });
  it("will not count one identity twice when capability sets overlap",()=>{
    const agents=[{...agentFixture[0],capabilities:["plan","analyze","verify"] as const,permissions:["mission:plan","attendance:read","report:verify"] as const}];
    expect(previewMissionReadiness(agents,"fixture",true).roles.map(role=>role.eligible)).toEqual([1,0,0]);
  });
  it("reports an unavailable live configuration separately from registry readiness",()=>{
    expect(previewMissionReadiness(agentFixture,"live",false)).toMatchObject({ready:false,providerReady:false});
  });
});
describe("verified operator decision packet",()=>{
  it("separates actionable low-attendance rows from unknown counts and excludes exact-threshold rows",()=>{
    const packet=buildDecisionPacket(run);
    expect(packet?.report).toEqual(report);
    expect(packet?.rows.map(row=>[row.id,row.reason,row.attended,row.eligible])).toEqual([
      ["S-001","below_threshold",11,20],["S-005","below_threshold",14,20],["S-008","below_threshold",7,10],["S-004","unknown_denominator",0,0]
    ]);
    const csv=decisionCsv(packet!);
    expect(csv.split("\r\n")).toHaveLength(6);
    expect(csv).toContain("S-004,unknown_denominator,0,0,,75");
    expect(csv).not.toContain("S-002,");
  });
  it("refuses rejected, cancelled, unfinished, and attack runs",()=>{
    for(const state of ["QUEUED","ANALYZING","VERIFYING","FAILED","CANCELLED","REJECTED"])expect(buildDecisionPacket({...run,state})).toBeNull();
    expect(buildDecisionPacket({...run,scenario:"bad-work"})).toBeNull();
  });
  it("refuses mismatched fixture version, fabricated report and incomplete/failed verification",()=>{
    expect(buildDecisionPacket({...run,fixtureVersion:"other-fixture"})).toBeNull();
    expect(buildDecisionPacket({...run,report:{...report,flaggedIds:[]}})).toBeNull();
    expect(buildDecisionPacket({...run,verification:{...verified,pass:false}})).toBeNull();
    expect(buildDecisionPacket({...run,verification:{...verified,checks:[]}})).toBeNull();
    expect(buildDecisionPacket({...run,verification:{...verified,checks:verified.checks.map(check=>({...check,field:"fake"}))}})).toBeNull();
    expect(buildDecisionPacket({...run,id:"=HYPERLINK(1)"})).toBeNull();
  });
  it("accepts thorough reports and treats zero follow-ups as a genuine empty result",()=>{
    const low=analyzeAttendance(attendanceFixture,1);
    const v=verifyAttendance(attendanceFixture,low,1,"thorough");
    const p=buildDecisionPacket({...run,threshold:1,depth:"thorough",report:low,verification:v});
    expect(p?.checksPassed).toBe(9);
    expect(p?.rows.map(row=>row.reason)).toEqual(["unknown_denominator"]);
  });
});
