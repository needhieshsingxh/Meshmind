"use client";
import {useState,type ChangeEvent} from "react";
import {Database,FileUp,CheckCircle2,Trash2} from "lucide-react";
import {readAttendanceInput} from "@/domain/product";
import {inspection} from "@/domain/customer-tools";
import type {AttendanceRow} from "@/domain/attendance";
import Link from "next/link";
export function ProductDataSource({rows,onRows,disabled,openConnections}:{rows:AttendanceRow[]|null;onRows:(value:AttendanceRow[]|null)=>void;disabled:boolean;openConnections:()=>void}){
  const [paste,setPaste]=useState(""),[error,setError]=useState(""),[expanded,setExpanded]=useState(!rows);
  function importText(text:string){try{const validated=readAttendanceInput(text);onRows(validated);setError("");setPaste("");setExpanded(false);}catch{setError("Invalid dataset. Use unique S-001 style IDs, whole counts (0–366), and attended ≤ eligible. Remove names and extra columns.");}}
  async function upload(event:ChangeEvent<HTMLInputElement>){const file=event.target.files?.[0];event.target.value="";if(!file)return;if(file.size>24_000){setError("Import up to 100 records in a file under 24 KB.");return;}try{importText(await file.text());}catch{setError("Could not read file.");}}
  const quality=rows?inspection(rows):null;
  return <section className="customer-panel product-source" aria-label="Attendance data source">
    <div className="section-heading"><div><h2><Database size={19}/> Attendance data</h2><p className="muted">{rows?"This validated dataset will be used for the next mission.":"Import your pseudonymous attendance records or connect a data source."}</p></div>{rows&&<button type="button" className="compact-button" disabled={disabled} onClick={()=>{onRows(null);setExpanded(true)}}><Trash2 size={15}/> Clear</button>}</div>
    {rows&&<><div className="source-summary"><CheckCircle2 size={19}/><strong>{rows.length} valid records</strong><span>{quality?.unknown.length??0} unknown attendance</span><button className="compact-button" type="button" disabled={disabled} onClick={()=>setExpanded(!expanded)}>{expanded?"Hide import":"Replace data"}</button></div><details><summary>Preview records</summary><div className="table-wrap"><table><thead><tr><th>Record</th><th>Attended</th><th>Eligible</th></tr></thead><tbody>{rows.slice(0,10).map(row=><tr key={row.id}><td>{row.id}</td><td>{row.attended}</td><td>{row.eligible}</td></tr>)}</tbody></table></div>{rows.length>10&&<small>First 10 of {rows.length} records.</small>}</details></>}
    {expanded&&<><div className="source-actions"><label className="secondary-button file-import"><FileUp size={17}/> Import CSV / JSON<input type="file" disabled={disabled} accept=".csv,.json,text/csv,application/json" onChange={upload}/></label><button className="compact-button" disabled={disabled} type="button" onClick={openConnections}>Connect API / MCP</button></div><details><summary>Paste CSV or JSON</summary><label htmlFor="customer-paste">Records</label><textarea id="customer-paste" rows={5} disabled={disabled} maxLength={24000} placeholder={"id,attended,eligible\nS-001,12,20\nS-002,19,20"} value={paste} onChange={e=>setPaste(e.target.value)}/><button className="secondary-button" type="button" disabled={disabled||!paste.trim()} onClick={()=>importText(paste)}>Validate and use data</button></details><p className="muted source-note">Up to 100 pseudonymous records. Required columns: <code>id,attended,eligible</code>. Use IDs such as S-001, not real names, emails or student numbers. <a href="data:text/csv;charset=utf-8,id%2Cattended%2Celigible%0AS-001%2C%2C%0A" download="attendance-template.csv">CSV template</a>.</p></>}
    {error&&<p className="workspace-error" role="alert">{error}</p>}
    {!rows&&<p className="muted">Upload a file above or attach documents directly inside <Link href="/workspace?tab=mission">Mission Control</Link>.</p>}
  </section>
}
