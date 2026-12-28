"use client";
import { useEffect,useRef,useState } from "react";
import Link from "next/link";
import { ArrowUpRight,Bookmark,Check,Mic,MicOff,Search,ShieldCheck,Sparkles,Trash2,HelpCircle } from "lucide-react";
import { z } from "zod";
import { attendanceFixture,fixtureVersion } from "@/fixtures/attendance";
import { parseAttendanceCommand,inspection,compareThresholds,answerVerifiedReport } from "@/domain/customer-tools";
import { reportSchema } from "@/domain/attendance";
import { sourceRows } from "@/domain/product";
import {voiceSeconds,voiceMaxBytes} from "@/domain/voice";
import type { getRun, listAgents, listRuns } from "@/server/runs";
import { usePreferences } from "./preferences";
import { scenarioLabels,type Scenario } from "@/domain/mission";

type Run=Awaited<ReturnType<typeof getRun>>;
type Agent=Awaited<ReturnType<typeof listAgents>>[number];
type RunSummary=Awaited<ReturnType<typeof listRuns>>[number];
const presetSchema=z.object({threshold:z.number().int().min(1).max(100),mode:z.enum(["fixture","live"]),depth:z.enum(["standard","thorough"])});
type Preset=z.infer<typeof presetSchema>;
const presetsKey="meshmind.presets.v1";
function readPresets(){
  try { const value=z.array(presetSchema).max(8).safeParse(JSON.parse(localStorage.getItem(presetsKey)||"[]"));return value.success?value.data:[]; }catch{return []}
}
function writePresets(presets:Preset[]) { try {localStorage.setItem(presetsKey,JSON.stringify(presets));return true}catch{return false} }
type SpeechResult={results:ArrayLike<ArrayLike<{transcript:string}>>};
type Recognition={lang:string;continuous:boolean;interimResults:boolean;onresult:((event:SpeechResult)=>void)|null;onerror:(()=>void)|null;onend:(()=>void)|null;start:()=>void;stop:()=>void;abort:()=>void};
type SpeechWindow=Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};

export function MissionComposer({threshold,setThreshold,mode,setMode,depth,setDepth,live,disabled,startBlocked,onStart,lastRun,voiceEnabled,demoMode}:{
  threshold:number;setThreshold:(value:number)=>void;mode:"fixture"|"live";setMode:(value:"fixture"|"live")=>void;depth:"standard"|"thorough";setDepth:(value:"standard"|"thorough")=>void;live:{enabled:boolean;model:string|null};disabled:boolean;startBlocked?:boolean;voiceEnabled:boolean;demoMode:boolean;onStart:(threshold:number)=>void;lastRun:Run|null;
}){
  const {t}=usePreferences();
  const [command,setCommand]=useState(""),[message,setMessage]=useState(""),[list,setList]=useState<Preset[]>([]),[listening,setListening]=useState(false),[translating,setTranslating]=useState(false),[speechLanguage,setSpeechLanguage]=useState("en-IN");
  const recognizer=useRef<Recognition|null>(null);
  const capture=useRef<MediaRecorder|null>(null),media=useRef<MediaStream|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),cancelled=useRef(false),translation=useRef<AbortController|null>(null);
  useEffect(()=>{const frame=requestAnimationFrame(()=>setList(readPresets()));return()=>{cancelAnimationFrame(frame);recognizer.current?.abort();cancelled.current=true;translation.current?.abort();if(timer.current)clearTimeout(timer.current);if(capture.current?.state==="recording")capture.current.stop();media.current?.getTracks().forEach(track=>track.stop());}},[]);
  async function voice(){
    if(translating)return;
    if(listening){if(capture.current?.state==="recording")capture.current.stop();else recognizer.current?.stop();return}
    if(voiceEnabled){
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setMessage("Microphone recording requires a supported browser and HTTPS (or localhost).");return}
      if(!window.confirm("Record a short attendance instruction and send it to Groq for automatic multilingual translation. Do not say student names, account details or other private information. Continue?"))return;
      cancelled.current=false;
      try{
        const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(cancelled.current){stream.getTracks().forEach(track=>track.stop());return;}
        media.current=stream;
        const mime=["audio/webm;codecs=opus","audio/ogg;codecs=opus","audio/mp4"].find(type=>MediaRecorder.isTypeSupported(type));
        const recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);capture.current=recorder;
        const chunks:Blob[]=[];let size=0,tooLarge=false;
        recorder.ondataavailable=e=>{size+=e.data.size;if(size>voiceMaxBytes){tooLarge=true;if(recorder.state==="recording")recorder.stop();}else chunks.push(e.data);};
        recorder.onerror=()=>{cancelled.current=true;stream.getTracks().forEach(track=>track.stop());setListening(false);setMessage("Recording failed. Check browser microphone permissions.");};
        recorder.onstop=async()=>{
          if(timer.current)clearTimeout(timer.current);stream.getTracks().forEach(track=>track.stop());media.current=null;capture.current=null;setListening(false);
          if(cancelled.current)return;
          if(tooLarge||!size){setMessage("Audio was too long or empty. Record a shorter instruction.");return;}
          const blob=new Blob(chunks,{type:recorder.mimeType||mime||"audio/webm"});
          setTranslating(true);setMessage("Translating speech into a reviewable instruction…");
          const control=new AbortController();translation.current=control;
          try{const res=await fetch("/api/voice",{method:"POST",headers:{"Content-Type":blob.type},body:blob,signal:control.signal});const body=await res.json();
            if(!res.ok)throw new Error(body.error==="voice_quota_reached"?"Voice quota reached; try later.":body.error==="voice_not_enabled"?"Voice provider is not enabled.":"Voice translation failed. Check the Groq configuration and try again.");
            if(typeof body.text!=="string"||body.text.length>240)throw new Error("Please record a short attendance instruction.");
            if(!cancelled.current){setCommand(body.text);setMessage("Review the translated instruction, edit if necessary, then start the mission.");}
          }catch(err){if(!cancelled.current)setMessage(err instanceof Error?err.message:"Translation failed.");}
          finally{if(!cancelled.current)setTranslating(false);}
        };
        recorder.start(250);setListening(true);setMessage("Recording… tap the microphone to stop. Maximum "+voiceSeconds+" seconds.");
        timer.current=setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},voiceSeconds*1000);
      }catch(err){media.current?.getTracks().forEach(track=>track.stop());setListening(false);const name=err instanceof Error?err.name:"";setMessage(name==="NotAllowedError"?"Microphone permission denied. In Brave allow microphone access for localhost and retry.":name==="NotFoundError"?"No microphone found. Connect a microphone and retry.":"Could not start microphone recording.");}
      return;
    }
    const browser=window as SpeechWindow;const Speech=browser.SpeechRecognition??browser.webkitSpeechRecognition;
    if(!Speech){setMessage("Browser speech recognition is not available. Enable GROQ_VOICE_ENABLED and configure the Groq API key for microphone recording.");return}
    if(!window.confirm("Speech recognition may be processed by your browser's speech service. Use only a synthetic attendance instruction; no names or real student data. Continue?"))return;
    try{
      const recognition=new Speech();recognizer.current=recognition;
      recognition.lang=speechLanguage;recognition.continuous=false;recognition.interimResults=false;
      recognition.onresult=(event)=>{const text=event.results[0]?.[0]?.transcript??"";setCommand(text.slice(0,240));setMessage("Review the transcribed instruction, then start the mission.");};
      recognition.onerror=()=>{setListening(false);setMessage("Microphone unavailable or permission denied. Type your instruction.");};
      recognition.onend=()=>setListening(false);
      recognition.start();setListening(true);setMessage("");
    }catch{setMessage("Voice input could not start. Type your instruction.");setListening(false)}
  }
  function start(){
    setMessage("");
    const result=command.trim()?parseAttendanceCommand(command,threshold):{ok:true as const,threshold};
    if(!result.ok){setMessage(result.message);return}
    setThreshold(result.threshold);onStart(result.threshold);
  }
  function save(){
    if(!lastRun||lastRun.state!=="COMPLETED"||lastRun.scenario!=="normal")return;
    const preset=presetSchema.safeParse(lastRun); // DTO has the three relevant fields; z.object strips the rest.
    if(!preset.success)return;
    const next=[preset.data,...list.filter(entry=>JSON.stringify(entry)!==JSON.stringify(preset.data))].slice(0,8);
    if(writePresets(next)){setList(next);setMessage("Saved to this browser. No report or personal data stored.");}
    else setMessage("Browser storage is unavailable.");
  }
  function runExampleMission(){
    setMessage("");
    setCommand("Analyze attendance below 75%");
    setThreshold(75);
    setMode("fixture");
    onStart(75);
  }
  return <section className="mission-composer" aria-label="Mission composer">
    <div className="section-heading"><div><h2>{t("Assign a demo mission","डेमो मिशन सौंपें")}</h2><p>{t("This synthetic demo uses attendance analysis. Open the full workspace for general-purpose missions.","यह सिंथेटिक डेमो उपस्थिति विश्लेषण का उपयोग करता है। सामान्य मिशनों के लिए पूरा वर्कस्पेस खोलें।")}</p></div><span className="help-hint" title="This synthetic demo uses attendance analysis. Open the full workspace for general-purpose missions."><HelpCircle size={17}/></span></div>
    <div className="button-row" style={{marginBottom:12}}>
      {demoMode && <button type="button" className="secondary-button" disabled={disabled||startBlocked} onClick={runExampleMission}><Sparkles size={15}/> {t("Try example mission (75% attendance)","उदाहरण मिशन चलाएँ (75% उपस्थिति)")}</button>}
      {demoMode && <Link href="/workspace" className="primary-button" style={{padding:"9px 14px",fontSize:13}}>{t("Open Full Workspace","पूरा वर्कस्पेस खोलें")} <ArrowUpRight size={15}/></Link>}
    </div>
    <div className="command-input"><textarea aria-label={t("Mission instruction","मिशन निर्देश")} maxLength={240} disabled={disabled} value={command} onChange={event=>setCommand(event.target.value)} placeholder={t("Analyze attendance below 75%…","75% से कम उपस्थिति का विश्लेषण करें…")}/><button type="button" title={t("Voice input","आवाज़ से निर्देश")} aria-label={t("Voice input","आवाज़ से निर्देश")} disabled={disabled||translating} className={"icon-button "+(listening?"voice-active":"")} onClick={voice}>{listening?<MicOff size={20}/>:<Mic size={20}/>}</button></div>
    {!voiceEnabled&&<div className="voice-controls"><label htmlFor="speech-language">Browser speech language</label><select id="speech-language" disabled={disabled||listening} value={speechLanguage} onChange={e=>setSpeechLanguage(e.target.value)}><option value="en-IN">English</option><option value="hi-IN">Hindi</option></select><small>Auto-detect and translate multilingual speech with the configured Groq voice provider.</small></div>}
    {voiceEnabled&&<p className="muted source-note">Voice: automatic multilingual translation · review before running.</p>}
    <div className="composer-settings">
      <div><label htmlFor="mission-threshold">{t("Attendance threshold","उपस्थिति सीमा")}</label><div className="threshold-field"><input id="mission-threshold" type="number" min={1} max={100} value={threshold} disabled={disabled} onChange={event=>{setThreshold(Math.max(1,Math.min(100,Math.floor(Number(event.target.value)||1))));setCommand("");}}/><span>%</span></div></div>
      <div><label htmlFor="mission-mode">{t("Analyst execution","विश्लेषक का प्रकार")}</label><select id="mission-mode" disabled={disabled} value={mode} onChange={event=>setMode(event.target.value==="live"?"live":"fixture")}><option value="fixture">{demoMode?t("Deterministic fixture","नमूना डेटा"):t("Verified calculation","सत्यापित गणना")}</option><option value="live" disabled={!live.enabled}>Live Groq {live.enabled?live.model:"(not enabled)"}</option></select></div>
      <div><label htmlFor="mission-depth">{t("Verification","सत्यापन")}</label><select id="mission-depth" value={depth} disabled={disabled} onChange={event=>setDepth(event.target.value==="thorough"?"thorough":"standard")}><option value="standard">{t("Standard · 6 checks","मानक · 6 जाँच")}</option><option value="thorough">{t("Thorough · 9 checks","विस्तृत · 9 जाँच")}</option></select></div>
      <button className="primary-button" disabled={disabled||startBlocked} aria-describedby={startBlocked?"mission-readiness":undefined} onClick={start}>{t("Start mission","मिशन शुरू करें")} <ArrowUpRight size={16}/></button>
    </div>
    <p className="composer-note">{demoMode?t("Only synthetic records. Review the command before execution.","केवल नमूना रिकॉर्ड। निर्देश की पुष्टि करें।"):t("Your imported records are analyzed and independently verified. Review the instruction first.","आपके आयातित रिकॉर्ड का स्वतंत्र सत्यापन होता है।")}</p>
    {message&&<p className="form-feedback" role="status">{message}</p>}
    <div className="preset-row"><span>{t("Reusable missions","सहेजे मिशन")}</span>{lastRun?.state==="COMPLETED"&&lastRun.scenario==="normal"&&<button onClick={save} className="compact-button"><Bookmark size={15}/> {t("Save last mission","पिछला मिशन सहेजें")}</button>}{list.map((preset,i)=><div key={i} className="preset-item"><button disabled={disabled||preset.mode==="live"&&!live.enabled} onClick={()=>{setThreshold(preset.threshold);setMode(preset.mode);setDepth(preset.depth);setCommand("");setMessage("Preset loaded; start when ready.");}}>{preset.threshold}% · {preset.mode} · {preset.depth}</button><button aria-label={"Remove preset "+(i+1)} onClick={()=>{const next=list.filter((_,index)=>index!==i);if(writePresets(next))setList(next);}}><Trash2 size={13}/></button></div>)}</div>
  </section>
}
export function ResultTools({run}:{run:Run|null}){
  const {t,lang}=usePreferences();
  const [question,setQuestion]=useState(""),[answer,setAnswer]=useState<ReturnType<typeof answerVerifiedReport>|null>(null),[whatIf,setWhatIf]=useState(run?.threshold??75);
  const report=reportSchema.safeParse(run?.report);
  if(!run||run.state!=="COMPLETED"||!report.success)return null;
  let rows;try{rows=sourceRows(run,attendanceFixture,fixtureVersion)}catch{return null}
  const comparison=compareThresholds(rows,run.threshold,whatIf);
  return <div className="result-tools">
    <section><h3>{t("Ask your result","परिणाम से सवाल पूछें")}</h3><p className="muted">{t("Answers come directly from verified evidence, not a generated guess.","उत्तर सत्यापित साक्ष्य से आते हैं।")}</p><form onSubmit={event=>{event.preventDefault();setAnswer(answerVerifiedReport(run.report,true,question,lang));}}><input aria-label="Question about report" value={question} onChange={event=>setQuestion(event.target.value)} placeholder={t("Which students are flagged?","कौन से छात्र चिह्नित हैं?")} maxLength={180} required/><button type="submit" className="compact-button">{t("Ask","पूछें")} <ArrowUpRight size={14}/></button></form><div className="question-chips">{[["Which are flagged?","कौन चिह्नित हैं?"],["Weighted attendance?","भारित उपस्थिति?"],["Unknown records?","अज्ञात रिकॉर्ड?"]].map(([en,hi])=>{const text=t(en,hi);return <button key={text} onClick={()=>{setQuestion(text);setAnswer(answerVerifiedReport(run.report,true,text,lang));}}>{text}</button>})}</div>{answer&&<div className="evidence-answer" aria-live="polite"><p>{answer.answer}</p>{answer.source&&<small>{answer.source} · {run.id.slice(0,8)}</small>}</div>}</section>
    <section><h3>{t("What-if analysis","क्या होगा यदि")}</h3><p className="muted">{t("Compare another threshold against the same dataset. This does not change the signed result.","उसी नमूना डेटा पर दूसरी सीमा की तुलना करें। हस्ताक्षरित परिणाम नहीं बदलता।")}</p><label htmlFor="what-if">{t("Proposed threshold","प्रस्तावित सीमा")}: <strong>{whatIf}%</strong></label><input id="what-if" type="range" min={1} max={100} value={whatIf} onChange={event=>setWhatIf(Number(event.target.value))}/><div className="compare-result"><span>{run.threshold}% baseline <strong>{comparison.baseline.flaggedIds.length} flagged</strong></span><ArrowUpRight size={18}/><span>{whatIf}% proposed <strong>{comparison.proposed.flaggedIds.length} flagged</strong></span></div><p>Newly flagged: {comparison.added.join(", ")||"none"}. Removed: {comparison.removed.join(", ")||"none"}.</p></section>
  </div>
}
export function DataQuality(){
  const {t}=usePreferences();
  const [sample,setSample]=useState(JSON.stringify(attendanceFixture,null,2)),[result,setResult]=useState(inspection(attendanceFixture));
  function inspect(){try{setResult(inspection(JSON.parse(sample)))}catch{setResult({valid:false,total:0,unknown:[],issues:[{row:"Dataset",message:"Invalid JSON syntax."}]})}}
  return <section className="customer-panel"><h2>{t("Data quality assistant","डेटा गुणवत्ता सहायक")}</h2><p className="muted">Inspect synthetic records locally before running a mission. Paste made-up JSON only; this check never transmits or replaces the mission fixture.</p><div className="quality-grid"><div><label htmlFor="quality-input">Synthetic JSON</label><textarea id="quality-input" value={sample} maxLength={15000} onChange={event=>setSample(event.target.value)} rows={12}/><div className="button-row"><button className="primary-button" onClick={inspect}>{t("Inspect data","डेटा जाँचें")}</button><button className="secondary-button" onClick={()=>{setSample(JSON.stringify(attendanceFixture,null,2));setResult(inspection(attendanceFixture));}}>{t("Reset sample","नमूना रीसेट करें")}</button></div></div><div><div className={"evidence-verdict "+(result.valid?"success":"danger")}><ShieldCheck size={21}/><strong>{result.valid?t("Valid dataset","मान्य डेटा"):t("Needs correction","सुधार आवश्यक")}</strong></div><dl className="metrics"><div><dt>Rows</dt><dd>{result.total}</dd></div><div><dt>Unknown</dt><dd>{result.unknown.length}</dd></div><div><dt>Issues</dt><dd>{result.issues.length}</dd></div></dl><ul className="result-checks">{result.issues.map((issue,index)=><li key={index}><span>{issue.row}</span><span>{issue.message}</span></li>)}</ul></div></div></section>
}
export function AgentDirectory({agents,onToggle,disabled}:{agents:Agent[];onToggle:(id:string,enabled:boolean)=>void;disabled:boolean}){
  const {t}=usePreferences();const [query,setQuery]=useState("");
  const filtered=agents.filter(agent=>(agent.name+" "+agent.capabilities.join(" ")+" "+agent.ownerLabel).toLowerCase().includes(query.toLowerCase()));
  return <section className="customer-panel"><div className="section-heading"><div><h2>{t("Agent directory","एजेंट निर्देशिका")}</h2><p className="muted">Registered identities, capability scope, independently earned reputation.</p></div><div className="search-field"><Search size={16}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder={t("Search agents","एजेंट खोजें")} aria-label="Search agents"/></div></div><div className="directory-grid">{filtered.map(agent=><article key={agent.id}><div className="directory-head"><div className="agent-mark">{agent.name.slice(0,1)}</div><div><h3>{agent.name}</h3><p>{agent.ownerLabel}</p></div><span className={agent.enabled?"success":"muted"}>{agent.enabled?"Enabled":"Disabled"}</span></div><div className="reputation-track"><span>Reputation</span><strong>{agent.reputation}/100</strong><i><b style={{width:agent.reputation+"%"}}/></i></div><p><strong>Capabilities</strong> {agent.capabilities.join(", ")||"None"}</p><p><strong>Permissions</strong> {agent.permissions.join(", ")||"None"}</p><details><summary>Public key fingerprint</summary><code className="fingerprint">{agent.fingerprint}</code></details><button className="secondary-button" disabled={disabled} onClick={()=>onToggle(agent.id,!agent.enabled)}>{agent.enabled?t("Revoke access","अनुमति हटाएँ"):t("Restore access","अनुमति लौटाएँ")}</button></article>)}</div>{!filtered.length&&<p className="muted">No matching agents.</p>}</section>
}
export function Decisions({history,onOpen,onReview,busy}:{history:RunSummary[];onOpen:(id:string)=>void;onReview:(id:string)=>void;busy:boolean}){
  const {t}=usePreferences();
  const pending=history.filter(run=>(run.state==="FAILED"||run.state==="REJECTED")&&!run.reviewedAt);
  const reviewed=history.filter(run=>run.reviewedAt);
  return <section className="customer-panel"><h2>{t("Decision inbox","निर्णय इनबॉक्स")}</h2><p className="muted">Review rejected or failed runs. Acknowledgement records your review without changing the result or ledger.</p>{!pending.length?<div className="empty-panel"><Check size={24}/><h3>{t("All caught up","सभी निर्णय देखे गए")}</h3><p>No findings need acknowledgement.</p></div>:<div className="decision-list">{pending.map(run=><article key={run.id}><div><h3>{scenarioLabels[run.scenario as Scenario]}</h3><p>{run.state} · {new Date(String(run.createdAt)).toLocaleString()}</p></div><div className="button-row"><button className="secondary-button" disabled={busy} onClick={()=>onOpen(run.id)}>{t("View evidence","साक्ष्य देखें")}</button><button className="primary-button" disabled={busy} onClick={()=>onReview(run.id)}>{t("Acknowledge","समीक्षा स्वीकार करें")}</button></div></article>)}</div>}{!!reviewed.length&&<h3 className="muted">{reviewed.length} acknowledged finding{reviewed.length===1?"":"s"}</h3>}</section>
}


