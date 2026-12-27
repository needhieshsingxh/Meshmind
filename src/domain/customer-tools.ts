import { z } from "zod";
import { reportSchema, validateDataset, analyzeAttendance } from "./attendance";

export function parseAttendanceCommand(value: string, fallback: number): {ok:true;threshold:number}|{ok:false;message:string} {
  const text = value.trim().replace(/[०-९]/g,d=>String("०१२३४५६७८९".indexOf(d)));
  if (!text || text.length > 240) return {ok:false,message:"Enter a short synthetic attendance instruction."};
  if (!/attendance|attend|उपस्थिति|हाज़िरी|हाजिरी/i.test(text)) return {ok:false,message:"Meshmind currently supports synthetic attendance analysis only."};
  const numbers = [...text.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?|प्रतिशत)/gi)];
  if(numbers.length>1)return {ok:false,message:"Use one attendance threshold at a time."};
  const threshold=numbers.length?Number(numbers[0][1]):fallback;
  if(!Number.isInteger(threshold)||threshold<1||threshold>100)return {ok:false,message:"Threshold must be a whole number from 1 to 100."};
  return {ok:true,threshold};
}
export function inspection(input: unknown) {
  try {
    const rows=validateDataset(input);
    return {valid:true as const, total:rows.length, unknown:rows.filter(row=>!row.eligible).map(row=>row.id), issues:rows.filter(row=>!row.eligible).map(row=>({row:row.id,message:"Zero eligible days; attendance must remain unknown."}))};
  } catch (err) {
    const issues=err instanceof z.ZodError?err.issues.map(issue=>({row:issue.path.length?"Row "+issue.path.join("."):"Dataset",message:issue.code==="custom"?"Duplicate ID or attended days exceed eligible days.":issue.code==="invalid_type"?"Missing or invalid value.":"Value does not meet the synthetic data format."})):[{row:"Dataset",message:"Input could not be validated."}];
    return {valid:false as const,total:Array.isArray(input)?input.length:0,unknown:[],issues};
  }
}
export function compareThresholds(input: unknown, from:number, to:number) {
  const baseline=analyzeAttendance(input,from),proposed=analyzeAttendance(input,to);
  return {baseline,proposed,added:proposed.flaggedIds.filter(id=>!baseline.flaggedIds.includes(id)),removed:baseline.flaggedIds.filter(id=>!proposed.flaggedIds.includes(id))};
}
export function answerVerifiedReport(report: unknown, verified: boolean, question: string) {
  const parsed=reportSchema.safeParse(report);
  if(!verified||!parsed.success)return {answer:"A verified report is required before asking about results.",source:null};
  const value=parsed.data,q=question.trim().toLowerCase();
  if(/unknown|missing|zero|अज्ञात|शून्य/.test(q))return {answer:value.unknownIds.length?value.unknownIds.join(", ")+" have no eligible attendance days; their attendance is unknown.":"No student records have unknown attendance.",source:"Independent check: unknownIds"};
  if(/flag|below|risk|threshold|कम|सीमा/.test(q))return {answer:value.flaggedIds.length+" students are below "+value.threshold+"%: "+(value.flaggedIds.join(", ")||"none")+".",source:"Independent checks: threshold, flaggedIds"};
  if(/weighted|rate|percentage|average|प्रतिशत|औसत/.test(q))return {answer:value.eligible?(100*value.attended/value.eligible).toFixed(1)+"% weighted attendance ("+value.attended+" attended of "+value.eligible+" eligible days).":"Attendance cannot be calculated because the denominator is zero.",source:"Independent checks: attended, eligible"};
  if(/student|count|record|छात्र|कितने/.test(q))return {answer:"The verified report contains "+value.students+" synthetic student records.",source:"Independent check: students"};
  return {answer:"Try asking about the flagged students, unknown records, weighted attendance or student count. Answers are limited to the verified report.",source:null};
}
