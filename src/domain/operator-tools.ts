import { z } from "zod";
import { discover, discoverTeam, type AgentProfile } from "./discovery";
import { reportSchema, verifyAttendance } from "./attendance";
import { attendanceFixture, fixtureVersion } from "../fixtures/attendance";
import {customerDatasetVersion,sourceRows} from "./product";

type ScopedRegistryAgent=Omit<AgentProfile,"scopeId">;
// Advisory snapshot of the session-owned directory. The server still authorizes,
// discovers, and checks live quotas independently when the run actually executes.
export function previewMissionReadiness(agents:readonly ScopedRegistryAgent[],mode:"fixture"|"live",liveEnabled:boolean){
  const scopeId="current-session";
  const registry=agents.map(agent=>({...agent,scopeId}));
  const planner=discover(registry,{scopeId,capability:"plan",permission:"mission:plan",excludeIds:[]});
  const team=planner.selected?discoverTeam(registry,planner.selected.id):null;
  const eligible=(result:ReturnType<typeof discover>|undefined)=>result?.candidates.filter(candidate=>candidate.reason==="selected"||candidate.reason==="lower_rank").length??0;
  const roles=[
    {role:"planner" as const,eligible:eligible(planner)},
    {role:"analyst" as const,eligible:eligible(team?.analyst)},
    {role:"verifier" as const,eligible:eligible(team?.verifier)},
  ];
  const providerReady=mode==="fixture"||liveEnabled;
  return {roles,providerReady,ready:providerReady&&roles.every(role=>role.eligible>0)};
}

const packetInput=z.object({
  id:z.uuid(),state:z.literal("COMPLETED"),scenario:z.literal("normal"),
  fixtureVersion:z.enum([fixtureVersion,customerDatasetVersion]),sourceRows:z.unknown().optional(),mode:z.enum(["fixture","live"]),
  threshold:z.number().int().min(1).max(100),depth:z.enum(["standard","thorough"]),
  report:reportSchema,
  verification:z.object({pass:z.literal(true),expected:reportSchema,checks:z.array(z.object({field:z.string(),pass:z.literal(true)})).min(6).max(9)}),
});
type FollowUpRow={id:string;reason:"below_threshold"|"unknown_denominator";attended:number;eligible:number;attendance:string|null};
export function buildDecisionPacket(input:unknown){
  const parsed=packetInput.safeParse(input);
  if(!parsed.success)return null;
  const run=parsed.data;
  // Refuse stale fixture versions or any claim not backed by stored checks and
  // a fresh independent calculation. This is a local report, not a new ledger event.
  let data;try{data=sourceRows(run,attendanceFixture,fixtureVersion)}catch{return null}
  const confirmed=verifyAttendance(data,run.report,run.threshold,run.depth);
  const expectedVerified=verifyAttendance(data,run.verification.expected,run.threshold,run.depth);
  if(!confirmed.pass||!expectedVerified.pass)return null;
  const observedFields=run.verification.checks.map(check=>check.field).sort();
  if(JSON.stringify(observedFields)!==JSON.stringify(confirmed.checks.map(check=>check.field).sort()))return null;
  const flagged=new Set(run.report.flaggedIds),unknown=new Set(run.report.unknownIds);
  const rows:FollowUpRow[]=data.filter(row=>flagged.has(row.id)||unknown.has(row.id)).map<FollowUpRow>(row=>({
    ...row,reason:unknown.has(row.id)?"unknown_denominator":"below_threshold",
    attendance:row.eligible?(100*row.attended/row.eligible).toFixed(1):null
  })).sort((a,b)=>a.reason.localeCompare(b.reason)||a.id.localeCompare(b.id));
  return {runId:run.id,fixtureVersion:run.fixtureVersion,customer:run.fixtureVersion===customerDatasetVersion,mode:run.mode,depth:run.depth,report:run.report,checksPassed:confirmed.checks.length,rows};
}
export type DecisionPacket=NonNullable<ReturnType<typeof buildDecisionPacket>>;
// Every cell is derived from a validated UUID, fixed schema, synthetic ID,
// whitelisted reason or finite numeric value. No free-form spreadsheet formulas.
export function decisionCsv(packet:DecisionPacket){
  const header="student_id,reason,attended_days,eligible_days,attendance_percent,threshold_percent,run_id,fixture_version,execution_mode";
  return [header,...packet.rows.map(row=>[row.id,row.reason,row.attended,row.eligible,row.attendance??"",packet.report.threshold,packet.runId,packet.fixtureVersion,packet.mode].join(",")),""].join("\r\n");
}

