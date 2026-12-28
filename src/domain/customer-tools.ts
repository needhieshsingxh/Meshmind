import { z } from "zod";
import { reportSchema, validateDataset, analyzeAttendance } from "./attendance";

const englishUnits:Record<string,number>={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9};
const englishNumbers:Record<string,number>={zero:0,...englishUnits,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
const hindiNumbers:Record<string,number>={"पचास":50,"पचपन":55,"साठ":60,"पैंसठ":65,"सत्तर":70,"पचहत्तर":75,"अस्सी":80,"पचासी":85,"नब्बे":90,"पंचानवे":95,"पचानवे":95,"सौ":100};
const externalAction=/\b(?:send|email|delete|publish|upload|contact|share|transfer|post|message)\b|भेज|हटा|मिटा|प्रकाशित|संपर्क/iu;
export function parseAttendanceCommand(value: string, fallback: number): {ok:true;threshold:number}|{ok:false;message:string} {
  const raw=value.trim();
  if (!raw || raw.length > 240) return {ok:false,message:"Enter a short attendance instruction."};
  if (!/attendance|attend|उपस्थिति|हाज़िरी|हाजिरी/i.test(raw)||externalAction.test(raw)) return {ok:false,message:"This synthetic demo uses attendance analysis. Open the full workspace for general-purpose missions."};
  if(/\b(?:above|over|greater than|at least)\b|से अधिक|से ज्यादा|से ज़्यादा/i.test(raw))return {ok:false,message:"Use a below-threshold attendance instruction."};
  let text=raw.replace(/[०-९]/g,d=>String("०१२३४५६७८९".indexOf(d))).toLowerCase().replace(/\bone hundred\b/g,"100");
  text=text.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b/g,(_,t:string,u:string)=>String(englishNumbers[t]+englishUnits[u]));
  text=text.replace(new RegExp("\\b("+Object.keys(englishNumbers).join("|")+")\\b","g"),word=>String(englishNumbers[word]));
  for(const [word,n] of Object.entries(hindiNumbers))text=text.replaceAll(word,String(n));
  if(/\b(?:minus|negative|point|decimal)\b|ऋण|दशमलव/.test(text))return {ok:false,message:"Threshold must be a whole number from 1 to 100."};
  if([...text.matchAll(/-?\d+(?:\.\d+)?/g)].length>1)return {ok:false,message:"Use one attendance threshold at a time."};
  const numbers=[...text.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?|प्रतिशत)/gi)];
  if(numbers.length>1)return {ok:false,message:"Use one attendance threshold at a time."};
  const otherNumbers=[...text.matchAll(/(?:below|under|less than|threshold(?: of)?)\s+(-?\d+(?:\.\d+)?)(?![\d.])/gi)];
  const hindiThreshold=text.match(/(-?\d+(?:\.\d+)?)\s*से कम/);
  if(numbers.length===0&&/%|percent|प्रतिशत/.test(text))return {ok:false,message:"Enter the threshold as a whole number, for example 75%."};
  if(otherNumbers.length>1||numbers.length&&otherNumbers.some(match=>Number(match[1])!==Number(numbers[0][1])))return {ok:false,message:"Use one attendance threshold at a time."};
  if(!numbers.length&&!otherNumbers.length&&!hindiThreshold&&(/\d|below|under|less than|threshold|से कम|सीमा/.test(text)))return {ok:false,message:"Specify a clear below-threshold instruction, for example attendance below 75%."};
  const threshold=Number(numbers[0]?.[1]??otherNumbers[0]?.[1]??hindiThreshold?.[1]??fallback);
  if(!Number.isInteger(threshold)||threshold<1||threshold>100)return {ok:false,message:"Threshold must be a whole number from 1 to 100."};
  return {ok:true,threshold};
}
export function inspection(input: unknown) {
  try {
    const rows=validateDataset(input);
    return {valid:true as const, total:rows.length, unknown:rows.filter(row=>!row.eligible).map(row=>row.id), issues:rows.filter(row=>!row.eligible).map(row=>({row:row.id,message:"Zero eligible days; attendance must remain unknown."}))};
  } catch (err) {
    const issues=err instanceof z.ZodError?err.issues.map(issue=>({row:issue.path.length?"Row "+issue.path.join("."):"Dataset",message:issue.code==="custom"?"Duplicate ID or attended days exceed eligible days.":issue.code==="invalid_type"?"Missing or invalid value.":"Value does not meet the pseudonymous data format."})):[{row:"Dataset",message:"Input could not be validated."}];
    return {valid:false as const,total:Array.isArray(input)?input.length:0,unknown:[],issues};
  }
}
export function compareThresholds(input: unknown, from:number, to:number) {
  const baseline=analyzeAttendance(input,from),proposed=analyzeAttendance(input,to);
  return {baseline,proposed,added:proposed.flaggedIds.filter(id=>!baseline.flaggedIds.includes(id)),removed:baseline.flaggedIds.filter(id=>!proposed.flaggedIds.includes(id))};
}
export function answerVerifiedReport(report: unknown, verified: boolean, question: string,lang:"en"|"hi"="en") {
  const t=(en:string,hi:string)=>lang==="hi"?hi:en;
  const parsed=reportSchema.safeParse(report);
  if(!verified||!parsed.success)return {answer:t("A verified report is required before asking about results.","प्रश्न पूछने से पहले सत्यापित रिपोर्ट आवश्यक है।"),source:null};
  const value=parsed.data,q=question.trim().toLowerCase();
  const unsupported={answer:t("Try asking about the flagged students, unknown records, weighted attendance or student count. Answers are limited to the verified report.","चिह्नित छात्रों, अज्ञात रिकॉर्ड, भारित उपस्थिति या छात्र संख्या के बारे में पूछें। उत्तर सत्यापित रिपोर्ट तक सीमित हैं।"),source:null};
  if(externalAction.test(q))return unsupported;
  if(/unknown|missing|zero|अज्ञात|शून्य/.test(q))return {answer:value.unknownIds.length?t(value.unknownIds.join(", ")+" have no eligible attendance days; their attendance is unknown.",value.unknownIds.join(", ")+" के लिए कोई पात्र उपस्थिति दिवस नहीं है; उनकी उपस्थिति अज्ञात है।"):t("No student records have unknown attendance.","किसी छात्र की उपस्थिति अज्ञात नहीं है।"),source:"Independent check: unknownIds"};
  if(/flag|below|risk|threshold|कम|सीमा|चिह्नित/.test(q))return {answer:t(value.flaggedIds.length+" students are below "+value.threshold+"%: "+(value.flaggedIds.join(", ")||"none")+".",value.threshold+"% से कम उपस्थिति वाले "+value.flaggedIds.length+" छात्र: "+(value.flaggedIds.join(", ")||"कोई नहीं")+"।"),source:"Independent checks: threshold, flaggedIds"};
  if(/weighted|rate|percentage|average|प्रतिशत|औसत|भारित/.test(q)){
    if(!value.eligible)return {answer:t("Attendance cannot be calculated because the denominator is zero.","कुल पात्र दिवस शून्य हैं, इसलिए उपस्थिति की गणना संभव नहीं है।"),source:"Independent checks: attended, eligible"};
    const rate=(100*value.attended/value.eligible).toFixed(1)+"%";return {answer:t(rate+" weighted attendance ("+value.attended+" attended of "+value.eligible+" eligible days).",rate+" भारित उपस्थिति ("+value.eligible+" पात्र दिवसों में "+value.attended+" उपस्थित)।"),source:"Independent checks: attended, eligible"};
  }
  if(/student|count|record|छात्र|कितने/.test(q))return {answer:t("The verified report contains "+value.students+" attendance records.","सत्यापित रिपोर्ट में "+value.students+" छात्र रिकॉर्ड हैं।"),source:"Independent check: students"};
  return unsupported;
}

