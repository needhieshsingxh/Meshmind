"use client";

import { Check, X, ShieldCheck, AlertTriangle } from "lucide-react";
import { z } from "zod";
import { reportSchema } from "@/domain/attendance";
import { attackEvidenceSchema } from "@/domain/mission";
import type { getRun, listAgents } from "@/server/runs";
type Run = Awaited<ReturnType<typeof getRun>>;
type Agent = Awaited<ReturnType<typeof listAgents>>[number];
const verificationSchema = z.object({ pass: z.boolean(), checks: z.array(z.object({field:z.string(),pass:z.boolean()})), expected: reportSchema });
const checkLabels: Record<string,string> = {threshold:"Threshold",students:"Student count",attended:"Attended days",eligible:"Eligible days",flaggedIds:"Below-threshold IDs",unknownIds:"Unknown attendance IDs",schema:"Report structure",partition:"Independent row partition",uniqueIds:"Unique and disjoint IDs",denominator:"Denominator consistency"};
export function MissionEvidence({run,agents}:{run:Run|null;agents:Agent[]}) {
  const parsed = reportSchema.safeParse(run?.report);
  const verification = verificationSchema.safeParse(run?.verification);
  const attack = attackEvidenceSchema.safeParse(run?.events.find(event => event.kind === "attack_result")?.evidence);
  const report = parsed.success ? parsed.data : null;
  return <>
    {attack.success && <div className="attack-evidence">
      <div className={"evidence-verdict " + (attack.data.passed?"success":"danger")}>{attack.data.passed?<ShieldCheck size={21}/>:<AlertTriangle size={21}/>}<strong>{attack.data.passed?"Defense verified":"Unexpected defense outcome"}</strong></div>
      <ul className="result-checks">{attack.data.checks.map(check=><li key={check.label}>{check.pass?<Check className="success" size={15}/>:<X className="danger" size={15}/>}<span>{check.label}</span></li>)}</ul>
      <h3>Reputation before & after</h3><div className="table-wrap"><table><thead><tr><th>Agent</th><th>Before</th><th>After</th></tr></thead><tbody>{attack.data.scores.map(item=><tr key={item.agentId}><td>{item.name}</td><td>{item.before}</td><td className={item.after<item.before?"danger":""}>{item.after}</td></tr>)}</tbody></table></div>
    </div>}
    {report && <>
      <div className={"evidence-verdict " + (verification.success?verification.data.pass?"success":"danger":"muted")}>{verification.success?(verification.data.pass?<ShieldCheck size={21}/>:<AlertTriangle size={21}/>):null}<strong>{verification.success?(verification.data.pass?"Independently verified":"Report rejected"):"Awaiting verification"}</strong></div>
      <dl className="metrics mission-metrics">
        <div><dt>Weighted attendance</dt><dd>{report.eligible ? (100*report.attended/report.eligible).toFixed(1)+"%" : "Unknown"}</dd><small>{report.attended} / {report.eligible} eligible days</small></div>
        <div><dt>Below {report.threshold}%</dt><dd>{report.flaggedIds.length}</dd><small>of {report.students} {run?.sourceRows?"pseudonymous records":"synthetic students"}</small></div>
        <div><dt>Unknown</dt><dd>{report.unknownIds.length}</dd><small>no eligible days</small></div>
      </dl>
      <h3>Flagged student IDs</h3><p className="id-list">{report.flaggedIds.length?report.flaggedIds.map(id=><code key={id}>{id}</code>):"None reported"}</p>
      <h3>Unknown attendance</h3><p className="id-list">{report.unknownIds.length?report.unknownIds.map(id=><code key={id}>{id}</code>):"None reported"}</p>
      {verification.success&&<><h3>Independent evidence checks</h3><ul className="result-checks">{verification.data.checks.map(check=><li key={check.field}>{check.pass?<Check className="success" size={15}/>:<X className="danger" size={15}/>}<span>{checkLabels[check.field]??check.field}</span></li>)}</ul></>}
      <details><summary>Structured report (JSON)</summary><pre>{JSON.stringify(run?.report,null,2)}</pre></details>
      {run?.verification&&<details><summary>Independent verification evidence (JSON)</summary><pre>{JSON.stringify(run.verification,null,2)}</pre></details>}
    </>}
    {!report&&!attack.success&&<p className="muted">No report has been submitted.</p>}
    {!!run?.reputation.length&&<><h3>Reputation changes</h3>{run.reputation.map(event=><p className="reputation-line" key={event.agentId}><span>{agents.find(agent=>agent.id===event.agentId)?.name??event.agentId}</span><strong className={event.delta>0?"success":"danger"}>{event.delta>0?"+":""}{event.delta}</strong></p>)}</>}
    {!!run?.reviews.length&&<><h3>Verified feedback</h3>{run.reviews.map(review=><p key={review.authorId+review.targetId}>{agents.find(agent=>agent.id===review.authorId)?.name} → {agents.find(agent=>agent.id===review.targetId)?.name}: {review.rating}/5 <small className="muted"> · no reputation credit</small></p>)}</>}
  </>;
}

