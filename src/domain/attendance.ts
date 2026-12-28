import { z } from "zod";

const idSchema = z.string().regex(/^S-\d{3}$/);
const rowSchema = z.object({
  id: idSchema,
  attended: z.number().int().min(0).max(366),
  eligible: z.number().int().min(0).max(366),
}).strict().refine(row => row.attended <= row.eligible, "Attended days cannot exceed eligible days");
export const datasetSchema = z.array(rowSchema).min(1).max(100).refine(
  rows => new Set(rows.map(row => row.id)).size === rows.length,
  "Student IDs must be unique",
);
export type AttendanceRow = z.infer<typeof rowSchema>;
export const reportSchema = z.object({
  threshold: z.number().int().min(1).max(100),
  students: z.number().int().min(1).max(100),
  attended: z.number().int().min(0).max(36600),
  eligible: z.number().int().min(0).max(36600),
  flaggedIds: z.array(idSchema).max(100),
  unknownIds: z.array(idSchema).max(100),
}).strict();
export type AttendanceReport = z.infer<typeof reportSchema>;
const thresholdSchema = z.number().int().min(1).max(100);

export function validateDataset(input: unknown): AttendanceRow[] {
  return datasetSchema.parse(input);
}

export function analyzeAttendance(input: unknown, threshold = 75): AttendanceReport {
  const rows = validateDataset(input);
  thresholdSchema.parse(threshold);
  const report: AttendanceReport = { threshold, students: rows.length, attended: 0, eligible: 0, flaggedIds: [], unknownIds: [] };
  for (const row of rows) {
    report.attended += row.attended;
    report.eligible += row.eligible;
    if (row.eligible === 0) report.unknownIds.push(row.id);
    else if (100 * row.attended < threshold * row.eligible) report.flaggedIds.push(row.id);
  }
  report.flaggedIds.sort();
  report.unknownIds.sort();
  return report;
}

// Independent implementation: never accept the analyst's denominator, threshold or flagged IDs as truth.
export function verifyAttendance(input: unknown, submitted: unknown, threshold = 75, depth: "standard"|"thorough" = "standard") {
  const rows = validateDataset(input);
  thresholdSchema.parse(threshold);
  const expected: AttendanceReport = {
    threshold,
    students: rows.length,
    attended: rows.reduce((sum, row) => sum + row.attended, 0),
    eligible: rows.reduce((sum, row) => sum + row.eligible, 0),
    flaggedIds: rows.filter(row => row.eligible > 0 && row.attended * 100 / row.eligible < threshold).map(row => row.id).sort(),
    unknownIds: rows.filter(row => !row.eligible).map(row => row.id).sort(),
  };
  const parsed = reportSchema.safeParse(submitted);
  if (!parsed.success) return { pass: false, expected, checks: [{ field: "schema", pass: false }] };
  const actual = parsed.data;
  const checks = [
    { field: "threshold", pass: actual.threshold === threshold },
    { field: "students", pass: actual.students === expected.students },
    { field: "attended", pass: actual.attended === expected.attended },
    { field: "eligible", pass: actual.eligible === expected.eligible },
    { field: "flaggedIds", pass: JSON.stringify([...actual.flaggedIds].sort()) === JSON.stringify(expected.flaggedIds) },
    { field: "unknownIds", pass: JSON.stringify([...actual.unknownIds].sort()) === JSON.stringify(expected.unknownIds) },
  ];
  if(depth==="thorough"){
    const known=rows.filter(row=>row.eligible>0);
    // A third check independently partitions all known records by integer products.
    const below=new Set(known.filter(row=>100*row.attended<threshold*row.eligible).map(row=>row.id));
    const reported=new Set(actual.flaggedIds);
    const unknown=new Set(actual.unknownIds);
    checks.push(
      {field:"partition",pass:known.every(row=>reported.has(row.id)===below.has(row.id))&&reported.size===below.size},
      {field:"uniqueIds",pass:reported.size===actual.flaggedIds.length&&unknown.size===actual.unknownIds.length&&[...reported].every(id=>!unknown.has(id))},
      {field:"denominator",pass:actual.attended<=actual.eligible&&actual.eligible===known.reduce((total,row)=>total+row.eligible,0)},
    );
  }
  return { pass: checks.every(check => check.pass), expected, actual, checks };
}

