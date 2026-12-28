"use client";

import { CheckCircle2, AlertCircle, Download, Printer, ArrowUpRight } from "lucide-react";
import { type DecisionPacket, decisionCsv, type previewMissionReadiness } from "@/domain/operator-tools";
import { usePreferences } from "./preferences";

export function MissionReadiness({readiness,onOpenDirectory}:{readiness:ReturnType<typeof previewMissionReadiness>;onOpenDirectory:()=>void}){
  const {t}=usePreferences();
  const labels={planner:t("Planner","योजनाकार"),analyst:t("Analyst","विश्लेषक"),verifier:t("Verifier","सत्यापक")};
  const roleBlocked=readiness.roles.some(role=>role.eligible===0);
  return <section id="mission-readiness" className={"mission-readiness "+(readiness.ready?"readiness-ready":"readiness-blocked")} aria-label={t("Mission readiness","मिशन की तैयारी")}>
    <div className="readiness-main">
      <span className="readiness-heading">{readiness.ready?<CheckCircle2 size={17}/>:<AlertCircle size={17}/>} <strong>{readiness.ready?t("Ready to discover agents","एजेंट खोजने के लिए तैयार"):t("Resolve readiness checks","तैयारी की जाँच करें")}</strong></span>
      <div className="readiness-roles">{readiness.roles.map(role=><span key={role.role} className={role.eligible?"":"role-unavailable"}>{labels[role.role]} <b>{role.eligible}</b><small> {t("eligible","योग्य")}</small></span>)}</div>
    </div>
    {!readiness.ready&&<div className="readiness-remediation">
      {roleBlocked&&<><p>{t("A required role has no eligible distinct agent. Restore permissions in the directory before starting.","एक आवश्यक भूमिका में योग्य अलग एजेंट नहीं है। मिशन शुरू करने से पहले निर्देशिका में अनुमति लौटाएँ।")}</p><button className="compact-button" type="button" onClick={onOpenDirectory}>{t("Open agent directory","एजेंट निर्देशिका खोलें")} <ArrowUpRight size={14}/></button></>}
      {!readiness.providerReady&&<p>{t("Live inference is not configured. Switch to fixture mode to continue.","लाइव विश्लेषण कॉन्फ़िगर नहीं है। जारी रखने के लिए नमूना मोड चुनें।")}</p>}
    </div>}
    <details><summary>{t("What this checks","यह क्या जाँचता है")}</summary><p>{t("Current directory snapshot: enabled agents, capability, permission and distinct identity. The server repeats discovery and authorization; quotas and provider availability can still change.","वर्तमान निर्देशिका: सक्रिय एजेंट, क्षमता, अनुमति और अलग पहचान। सर्वर दोबारा खोज और अनुमति की जाँच करता है; कोटा और सेवा की उपलब्धता बदल सकती है।")}</p></details>
  </section>;
}

export function DecisionReport({packet}:{packet:DecisionPacket}){
  const {t}=usePreferences();
  const report=packet.report;
  const count=(reason:"below_threshold"|"unknown_denominator")=>packet.rows.filter(row=>row.reason===reason).length;
  function download(){
    const url=URL.createObjectURL(new Blob([decisionCsv(packet)],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");
    a.href=url;a.download="meshmind-follow-up-"+packet.runId.slice(0,8)+".csv";a.click();
    // Allow the browser to consume the blob before releasing the object URL.
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section className="decision-report customer-panel" aria-label={t("Verified follow-up report","सत्यापित अनुवर्ती रिपोर्ट")}>
    <div className="decision-report-head">
      <div><h2>{t("Verified follow-up report","सत्यापित अनुवर्ती रिपोर्ट")}</h2><p className="muted">{packet.customer?t("Your pseudonymous dataset. Review evidence before any action.","आपका छद्मनाम डेटा। कार्रवाई से पहले साक्ष्य देखें।"):t("Synthetic records only. Review the evidence before deciding on any action.","केवल नमूना रिकॉर्ड। कोई निर्णय लेने से पहले साक्ष्य देखें।")}</p></div>
      <div className="decision-report-actions"><button type="button" className="secondary-button" onClick={download}><Download size={16}/> {t("Download CSV","CSV डाउनलोड करें")}</button><button type="button" className="secondary-button" onClick={()=>window.print()}><Printer size={16}/> {t("Print report","रिपोर्ट प्रिंट करें")}</button></div>
    </div>
    <div className="decision-report-meta"><span><CheckCircle2 size={16}/> {packet.checksPassed} {t("independent checks passed","स्वतंत्र जाँच सफल")}</span><code>{packet.fixtureVersion} · {packet.mode==="fixture"?packet.customer?t("Verified calculation","सत्यापित गणना"):t("Fixture","नमूना"):t("Live analyst","लाइव विश्लेषक")} · {packet.depth}</code><code>{t("Run","मिशन")} {packet.runId}</code></div>
    <dl className="decision-report-counts">
      <div><dt>{t("Weighted attendance","भारित उपस्थिति")}</dt><dd>{report.eligible?(100*report.attended/report.eligible).toFixed(1)+"%":t("Unknown","अज्ञात")}</dd><small>{report.attended}/{report.eligible} {t("eligible days","पात्र दिन")}</small></div>
      <div><dt>{t("Below threshold","सीमा से कम")} ({report.threshold}%)</dt><dd>{count("below_threshold")}</dd><small>{t("Review attendance","उपस्थिति की समीक्षा")}</small></div>
      <div><dt>{t("Unknown attendance","अज्ञात उपस्थिति")}</dt><dd>{count("unknown_denominator")}</dd><small>{t("Resolve missing denominator","पात्र दिन जाँचें")}</small></div>
    </dl>
    {packet.rows.length?<div className="table-wrap"><table>
      <thead><tr><th>{packet.customer?t("Record ID","रिकॉर्ड आईडी"):t("Synthetic ID","नमूना आईडी")}</th><th>{t("Attended / eligible","उपस्थित / पात्र")}</th><th>{t("Attendance","उपस्थिति")}</th><th>{t("Reason / Suggested next step","कारण / सुझाया अगला कदम")}</th></tr></thead>
      <tbody>{packet.rows.map(row=><tr key={row.id}><td><code>{row.id}</code></td><td>{row.attended} / {row.eligible}</td><td>{row.attendance===null?t("Unknown","अज्ञात"):row.attendance+"%"}</td><td>{row.reason==="below_threshold"?t("Below threshold — review attendance record","सीमा से कम — उपस्थिति रिकॉर्ड की समीक्षा करें"):t("No eligible days — validate source data; do not treat as absent","कोई पात्र दिन नहीं — स्रोत डेटा जाँचें; अनुपस्थित न मानें")}</td></tr>)}</tbody>
    </table></div>:<p>{t("No flagged or unknown records. No follow-up suggested.","कोई चिह्नित या अज्ञात रिकॉर्ड नहीं। अनुवर्ती कार्रवाई आवश्यक नहीं।")}</p>}
    <p className="decision-report-note">{t("Percentages are rounded for display; classifications use exact counts. This export is a derived summary of the verified run, not a signed certificate. No messages or external actions are sent.","प्रतिशत दिखाने के लिए गोल किए गए हैं; वर्गीकरण सटीक गिनती पर आधारित है। यह सत्यापित मिशन का सारांश है, हस्ताक्षरित प्रमाणपत्र नहीं। कोई संदेश या बाहरी कार्रवाई नहीं भेजी जाती।")}</p>
  </section>;
}

