import type { DtrRecord, Student, WeeklyReport } from "./storage";
import type { SheetData } from "write-excel-file/browser";

/** One student's row from a spreadsheet. `weeks[i]` is null when that week is blank. */
export type ImportRow = {
  sheet: string;
  rowNo: number;
  studentNo: string;
  name: string;
  weeks: ({ hours: number; reported: string } | null)[];
};

export type ParsedSheet = { weekCount: number; rows: ImportRow[] };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const text = (v: unknown) => String(v ?? "").trim();
const isoOf = (y: number, m: number, d: number) => {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return "";
  return dt.toLocaleDateString("en-CA");
};

/** Accepts Date cells, "Nov-23-26", "Nov 23, 2026" and "2026-11-23". Returns YYYY-MM-DD or "". */
export function parseReportDate(v: unknown): string {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toLocaleDateString("en-CA");
  const s = text(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isoOf(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
  const m = s.match(/^([A-Za-z]{3,9})[-/ .]+(\d{1,2})[-,/ .]+(\d{2}|\d{4})$/);
  if (!m) return "";
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
  if (!month) return "";
  const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  return isoOf(year, month, +m[2]);
}

/**
 * Reads a sheet shaped like:
 *   row 1: Week 1 | Week 2 ...            (optional, ignored)
 *   row 2: No. | Student Number | Student Name | DTR Hours | Weekly Report | DTR Hours | Weekly Report ...
 * Every "DTR Hours" column is one week; the column after it ("Weekly Report") holds the date.
 * Returns null when the sheet has no such header (e.g. a company list).
 */
export function parseDtrSheet(sheet: string, data: unknown[][]): ParsedSheet | null {
  const headerIdx = data.findIndex((r) =>
    r.some((c) => /student\s*(number|no)/i.test(text(c)))
  );
  if (headerIdx < 0) return null;
  const header = data[headerIdx];
  const noCol = header.findIndex((c) => /student\s*(number|no)/i.test(text(c)));
  const nameCol = header.findIndex((c) => /student\s*name/i.test(text(c)));
  const hourCols = header.flatMap((c, i) => (/^dtr/i.test(text(c)) ? [i] : []));
  if (hourCols.length === 0) return null;

  const rows: ImportRow[] = [];
  for (let r = headerIdx + 1; r < data.length; r++) {
    const row = data[r];
    const studentNo = text(row[noCol]);
    if (!studentNo) continue;
    rows.push({
      sheet: sectionName(sheet),
      rowNo: r + 1,
      studentNo,
      name: nameCol >= 0 ? text(row[nameCol]) : "",
      weeks: hourCols.map((c) => {
        const raw = row[c];
        if (raw === null || raw === undefined || text(raw) === "") return null;
        const reportHeader = text(header[c + 1]);
        const reported = /report/i.test(reportHeader) ? parseReportDate(row[c + 1]) : "";
        return { hours: typeof raw === "number" ? raw : Number(text(raw)), reported };
      }),
    });
  }
  return { weekCount: hourCols.length, rows };
}

export type ImportPlan = {
  toAdd: DtrRecord[];
  toUpdate: DtrRecord[]; // already in the system but hours/date differ from the Excel
  duplicates: number; // identical to what is already in the system
  errors: { label: string; reason: string }[];
  missing: { studentNo: string; name: string }[];
  studentFixes: { id: string; section: string; order: number }[]; // section/order taken from the Excel
  reportsToAdd: WeeklyReport[]; // "passed" marks from the Excel's Weekly Report dates
  weekCounts: number[];
};

const MAX_WEEK_HOURS = 168;

/**
 * Copies the Excel as-is: each student's Week N cell becomes that student's Week N record,
 * with the hours and the report date exactly as written. No period is invented.
 * Re-importing the same file never duplicates; changed cells update the existing record.
 */
export function buildImportPlan(
  rows: ImportRow[],
  weekCount: number,
  students: Student[],
  existing: DtrRecord[],
  existingReports: WeeklyReport[] = []
): ImportPlan {
  const plan: ImportPlan = {
    toAdd: [],
    toUpdate: [],
    duplicates: 0,
    errors: [],
    missing: [],
    studentFixes: [],
    reportsToAdd: [],
    weekCounts: Array.from({ length: weekCount }, (_, w) => rows.filter((r) => r.weeks[w]).length),
  };

  const byNo = new Map(students.map((s) => [s.studentNo.trim().toLowerCase(), s]));
  const bySlot = new Map<string, DtrRecord>();
  for (const r of existing) if (r.weekNo) bySlot.set(`${r.studentId}|${r.weekNo}`, r);

  const missing = new Map<string, string>();
  const seen = new Set<string>();
  const reportSlots = new Set(existingReports.map((r) => `${r.studentId}|${r.weekNo}`));

  for (const row of rows) {
    const student = byNo.get(row.studentNo.toLowerCase());
    if (!student) {
      if (row.weeks.some(Boolean)) missing.set(row.studentNo, row.name);
      continue;
    }
    // The sheet name (ITE401...) is the section and the row order is the sort order.
    if (student.section !== row.sheet || student.order !== row.rowNo) {
      plan.studentFixes.push({ id: student.id, section: row.sheet, order: row.rowNo });
    }
    row.weeks.forEach((cell, w) => {
      if (!cell) return;
      const label = `${row.name || row.studentNo} (Week ${w + 1}, ${row.sheet} row ${row.rowNo})`;
      if (!(cell.hours > 0) || cell.hours > MAX_WEEK_HOURS) {
        plan.errors.push({
          label,
          reason: `Hours must be a number from 0 to ${MAX_WEEK_HOURS}.`,
        });
        return;
      }
      const slot = `${student.id}|${w + 1}`;
      if (seen.has(slot)) {
        plan.errors.push({ label, reason: "This student appears twice in the file for this week." });
        return;
      }
      seen.add(slot);

      // A Weekly Report date in the Excel means the student passed that week's report.
      if (cell.reported && !reportSlots.has(slot)) {
        reportSlots.add(slot);
        plan.reportsToAdd.push({
          id: crypto.randomUUID(),
          studentId: student.id,
          weekNo: w + 1,
          weekStart: "",
          weekEnd: "",
          accomplishments: "",
          submittedOn: cell.reported,
        });
      }

      const old = bySlot.get(slot);
      if (old) {
        if (old.totalHours === cell.hours && old.dateRecorded === cell.reported) plan.duplicates++;
        else plan.toUpdate.push({ ...old, totalHours: cell.hours, dateRecorded: cell.reported });
        return;
      }
      plan.toAdd.push({
        id: crypto.randomUUID(),
        studentId: student.id,
        periodStart: "",
        periodEnd: "",
        totalHours: cell.hours,
        dateRecorded: cell.reported,
        weekNo: w + 1,
      });
    });
  }
  plan.missing = [...missing].map(([studentNo, name]) => ({ studentNo, name }));
  return plan;
}

export type StudentImport = {
  studentNo: string;
  name: string;
  sheet: string;
  rowNo: number;
  company?: string;
};

/** "401" in a sheet tab means the ITE401 section. Anything else is kept as written. */
const sectionName = (sheet: string) => {
  const name = sheet.trim();
  return /^\d{3}$/.test(name) ? `ITE${name}` : name;
};

/** Unique students (by Student Number) found in the parsed rows. */
export function studentsFromRows(rows: ImportRow[]): StudentImport[] {
  const seen = new Map<string, StudentImport>();
  for (const r of rows) {
    const key = r.studentNo.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, { studentNo: r.studentNo, name: r.name, sheet: sectionName(r.sheet), rowNo: r.rowNo });
    }
  }
  return [...seen.values()];
}

/** Removes the same student number appearing on more than one sheet. */
export function uniqueStudents(list: StudentImport[]): StudentImport[] {
  const seen = new Map<string, StudentImport>();
  for (const s of list) {
    const key = s.studentNo.trim().toLowerCase();
    if (!seen.has(key)) seen.set(key, s);
  }
  return [...seen.values()];
}

/**
 * Reads a plain roster sheet shaped like:
 *   No. | Student Number | Student Name | Company Name | ...
 * Used by "Import Students from Excel" for files that are not DTR-hours sheets.
 * Returns an empty list when the sheet has no Student Number header.
 */
export function parseRosterSheet(sheet: string, data: unknown[][]): StudentImport[] {
  const headerIdx = data.findIndex((r) =>
    r.some((c) => /student\s*(number|no)/i.test(text(c)))
  );
  if (headerIdx < 0) return [];
  const header = data[headerIdx];
  const noCol = header.findIndex((c) => /student\s*(number|no)/i.test(text(c)));
  const nameCol = header.findIndex((c) => /student\s*name|^full\s*name$|^name$/i.test(text(c)));
  const companyCol = header.findIndex((c) => /company\s*name|^company$/i.test(text(c)));
  const sectionCol = header.findIndex((c) => /^section$|year\s*(and|&)?\s*section/i.test(text(c)));

  const rows: StudentImport[] = [];
  for (let r = headerIdx + 1; r < data.length; r++) {
    const row = data[r];
    const studentNo = text(row[noCol]);
    if (!studentNo) continue;
    const section = sectionCol >= 0 ? text(row[sectionCol]) : "";
    rows.push({
      studentNo,
      name: nameCol >= 0 ? text(row[nameCol]) : "",
      sheet: section || sectionName(sheet),
      rowNo: r + 1,
      company: companyCol >= 0 ? text(row[companyCol]) : "",
    });
  }
  return rows;
}

/** Cell colours used in the exported sheets. They match the colours in the grids on screen. */
export const XLSX_COLORS = {
  header: "#DCE6FF",
  total: "#EEF1F6",
  full: "#EAF6EE",
  part: "#FFF6E0",
  low: "#FDECEB",
  red: "#B3261E",
};

/** Downloads rows as an .xlsx file. The Excel library is only loaded when this runs. */
export async function downloadXlsx(
  fileName: string,
  sheetName: string,
  rows: SheetData,
  widths: number[]
) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile(rows, {
    // Excel sheet names can't have \ / ? * [ ] : and are at most 31 characters long.
    sheet: sheetName.replace(/[\\/?*[\]:]/g, "-").slice(0, 31) || "Sheet1",
    columns: widths.map((width) => ({ width })),
    stickyRowsCount: 1, // keep the header row in view
    stickyColumnsCount: 2, // keep # and Student Name in view
  }).toFile(fileName);
}