import { attentionOf, STALE_DAYS, cellLevel, totalStatus, WEEK_TARGET } from "../../lib/status";
import { useRef, useState } from "react";
import readXlsxFile from "read-excel-file/browser";
import { load, save, formatDate, formatPeriod } from "../../lib/storage";
import type { Student, DtrRecord, WeeklyReport } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import { toast } from "../../lib/toast";
import { useSection } from "../../lib/useSection";
import { useStudentFocus } from "../../lib/useStudentFocus";
import { useDataRefresh } from "../../lib/useDataVersion";
import { useDirty } from "../../lib/useDirty";
import { parseDtrSheet, buildImportPlan, downloadXlsx, XLSX_COLORS } from "../../lib/dtrImport";
import type { Cell, CellObject } from "write-excel-file/browser";
import type { ImportRow } from "../../lib/dtrImport";
import ConfirmDialog from "../../components/ConfirmDialog";
import EmptyState from "../../components/EmptyState";
import PrintHeader from "../../components/PrintHeader";
import { EVAL_KEY, evalInfo, evalLabel, evalDate, crossingWeek } from "../../lib/evaluation";
import type { Evaluation } from "../../lib/evaluation";
import {
  ACT_KEY,
  activityRequirement,
  countedHoursAcrossTerms,
  termCount,
} from "../../lib/activities";
import type { SchoolActivity } from "../../lib/activities";

const WEEKS_KEY = "ojt_report_weeks"; // week columns the admin added (shared with Weekly Reports)
const KEY = "ojt_dtr_records";
const REPORTS_KEY = "ojt_reports";

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD

/** Keeps the weekly report in sync with a DTR record: same week gets the DTR's date as "passed". */
function syncReportDate(studentId: string, weekNo: number, dateRecorded: string) {
  if (!weekNo || !dateRecorded) return;
  const reports = load<WeeklyReport[]>(REPORTS_KEY, []);
  const idx = reports.findIndex((r) => r.studentId === studentId && r.weekNo === weekNo);
  if (idx >= 0) {
    if (reports[idx].submittedOn === dateRecorded) return;
    const next = [...reports];
    next[idx] = { ...next[idx], submittedOn: dateRecorded };
    save(REPORTS_KEY, next);
    return;
  }
  save(REPORTS_KEY, [
    ...reports,
    {
      id: crypto.randomUUID(),
      studentId,
      weekNo,
      weekStart: "",
      weekEnd: "",
      accomplishments: "",
      submittedOn: dateRecorded,
    },
  ]);
}

function blank(studentId: string, week = "") {
  return { studentId, week, periodStart: "", periodEnd: "", totalHours: "", dateRecorded: today() };
}

function daysBetween(start: string, end: string) {
  return Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000);
}

type WeekEntry = Pick<DtrRecord, "totalHours" | "dateRecorded" | "periodStart" | "periodEnd">;

const entryOf = (r: DtrRecord): WeekEntry => ({
  totalHours: r.totalHours,
  dateRecorded: r.dateRecorded,
  periodStart: r.periodStart,
  periodEnd: r.periodEnd,
});

/**
 * Uses the recorded dates to put a student's week entries in order: the earliest dated paper
 * belongs to Week 1, the next to Week 2, and so on. The whole entry moves (hours + date + period),
 * while record IDs, student, and week numbers stay where they are. Records without a date are
 * left alone, so they never take someone else's paper.
 */
function autoOrderStudent(records: DtrRecord[], studentId: string) {
  const dated = records
    .filter((r) => r.studentId === studentId && r.weekNo && r.dateRecorded)
    .sort((a, b) => a.dateRecorded.localeCompare(b.dateRecorded) || (a.weekNo! - b.weekNo!));
  const weeks = dated.map((r) => r.weekNo!).sort((a, b) => a - b);
  const wanted = new Map<number, WeekEntry>();
  weeks.forEach((week, i) => wanted.set(week, entryOf(dated[i])));

  const changes: { week: number; date: string }[] = [];
  const next = records.map((r) => {
    if (!r.weekNo || !r.dateRecorded) return r;
    const entry = wanted.get(r.weekNo);
    if (!entry) return r;
    if (
      entry.dateRecorded === r.dateRecorded &&
      entry.totalHours === r.totalHours &&
      entry.periodStart === r.periodStart &&
      entry.periodEnd === r.periodEnd
    ) {
      return r;
    }
    changes.push({ week: r.weekNo, date: entry.dateRecorded });
    return { ...r, ...entry };
  });
  return { next, changes };
}

/** Makes every affected weekly report show the date its DTR week ended up with. */
function syncReportWeeks(studentId: string, records: DtrRecord[], weeks: Iterable<number>) {
  for (const week of new Set(weeks)) {
    const rec = records.find((r) => r.studentId === studentId && r.weekNo === week);
    if (rec?.dateRecorded) syncReportDate(studentId, week, rec.dateRecorded);
  }
}

// Arrow keys: [rows down, weeks right]
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

export default function AdminDTR() {
  const isAdmin = getCurrentAccount()?.role === "admin";
  const students = load<Student[]>("ojt_students", []);
  const [records, setRecords] = useState<DtrRecord[]>(() => load(KEY, []));
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(() => blank(""));
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [imp, setImp] = useState<{
    fileName: string;
    weekCount: number;
    rows: ImportRow[];
    skippedSheets: string[];
  } | null>(null);
  const [impError, setImpError] = useState("");
  const [reading, setReading] = useState(false);
  // The record waiting for "Remove these hours?" confirmation
  const [delRecId, setDelRecId] = useState<string | null>(null);
  // Evaluations that were marked as done (160 hrs, 350 hrs, ...)
  const [evals, setEvals] = useState<Evaluation[]>(() => load(EVAL_KEY, []));
  const [evalDialog, setEvalDialog] = useState<{
    kind: "mark" | "undo";
    studentId: string;
    milestone: number;
    week: string;
  } | null>(null);
  // Typing hours straight into a grid cell: { studentId, week (0-based), value }
  const [cellEdit, setCellEdit] = useState<{ studentId: string; week: number; value: string } | null>(null);
  const cellRef = useRef(cellEdit);
  // Swapping the recorded dates (and period ranges) of two weeks of the same student
  const [swap, setSwap] = useState<{ studentId: string; from: string; to: string } | null>(null);
  const [swapError, setSwapError] = useState("");
  // Week columns added with "+ Week" (remembered, and shared with the Weekly Reports page)
  const [extra, setExtraState] = useState(() => load<number>(WEEKS_KEY, 0));
  const setExtra = (n: number) => {
    setExtraState(n);
    save(WEEKS_KEY, n);
  };
  const [sortBy, setSortBy] = useState("excel");
  const [statusFilter, setStatusFilter] = useState("all");
  // The student the global search jumped to, highlighted in the grid.
  const [focusId, setFocusId] = useState<string | null>(null);

  // Pick up records entered elsewhere. Paused while a form or grid cell is open.
  useDataRefresh(() => {
    setRecords(load(KEY, []));
    setEvals(load(EVAL_KEY, []));
  });
  useDirty("admin-dtr", open || !!cellEdit || !!swap);

  // Same order as the Excel (by row), then by name for students added by hand.
  const sortedStudents = [...students].sort(
    (a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name)
  );
  const NO_SECTION = "No section";
  const sectionOf = (s: Student) => s.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [section, setSectionPick] = useSection(sections);
  useStudentFocus((id) => {
    const st = students.find((s) => s.id === id);
    if (!st) return;
    setSectionPick(sectionOf(st));
    setSortBy("excel");
    setStatusFilter("all");
    setFilter(st.studentNo.trim() || st.name);
    setFocusId(id);
  });
  const inSection = sortedStudents.filter((s) => sectionOf(s) === section);
  const q = filter.trim().toLowerCase();
  const searched = q
    ? inSection.filter(
        (s) => s.name.toLowerCase().includes(q) || s.studentNo.toLowerCase().includes(q)
      )
    : inSection;

  function recordsOf(studentId: string) {
    return records
      .filter((r) => r.studentId === studentId)
      .sort((a, b) => a.periodStart.localeCompare(b.periodStart));
  }

  // Week N column = the record with weekNo N (Excel import). Records added by hand
  // (no weekNo) fill the first free column, oldest period first.
  function slotsOf(studentId: string): (DtrRecord | undefined)[] {
    const mine = records.filter((r) => r.studentId === studentId);
    const slots: (DtrRecord | undefined)[] = [];
    for (const r of mine) if (r.weekNo) slots[r.weekNo - 1] = r;
    const rest = mine
      .filter((r) => !r.weekNo)
      .sort((a, b) => a.periodStart.localeCompare(b.periodStart));
    for (const r of rest) {
      let i = 0;
      while (slots[i]) i++;
      slots[i] = r;
    }
    return slots;
  }

  // Week columns are driven by the student with the most weeks.
  const dataWeeks = Math.max(1, ...inSection.map((s) => slotsOf(s.id).length));
  const maxWeeks = Math.max(dataWeeks, extra);
  // "- Week" only removes a column the admin added and nobody has hours in.
  const canRemoveWeek = maxWeeks > dataWeeks;
  const hoursOf = (id: string) => recordsOf(id).reduce((sum, r) => sum + r.totalHours, 0);
  const isDone = (s: Student) => s.requiredHours > 0 && hoursOf(s.id) >= s.requiredHours;

  // School activities are a separate bucket: entered hours only, capped at 50 per term.
  const activities = load<SchoolActivity[]>(ACT_KEY, []);
  const actOf = (id: string) => activities.filter((a) => a.studentId === id);
  const actRequiredOf = (s: Student) => activityRequirement(s.requiredHours);
  const actHoursOf = (s: Student) =>
    countedHoursAcrossTerms(actOf(s.id), termCount(s.requiredHours));

  // Filter by status, then sort (the default keeps the Excel order).
  const byStatus = searched.filter((s) => {
    if (statusFilter === "completed") return isDone(s);
    if (statusFilter === "notyet") return !isDone(s);
    if (statusFilter === "attention") return attentionOf(recordsOf(s.id)).kind !== "ok";
    if (statusFilter === "ready") return evalInfo(hoursOf(s.id), evalsOf(s.id)).kind === "ready";
    return true;
  });
  const filteredStudents =
    sortBy === "excel"
      ? byStatus
      : [...byStatus].sort((a, b) => {
          if (sortBy === "name") return a.name.localeCompare(b.name);
          const d = hoursOf(a.id) - hoursOf(b.id);
          return sortBy === "hours-desc" ? -d : d;
        });
  const rows = filteredStudents; // whole section on one page

  // Totals row (of the students currently shown)
  const sumTotal = rows.reduce((sum, s) => sum + hoursOf(s.id), 0);
  const sumRequired = rows.reduce((sum, s) => sum + s.requiredHours, 0);
  const sumActivities = rows.reduce((sum, s) => sum + actHoursOf(s), 0);
  const sumActivitiesRequired = rows.reduce((sum, s) => sum + actRequiredOf(s), 0);
  const weekSums = Array.from({ length: maxWeeks }, (_, i) =>
    rows.reduce((sum, s) => sum + (slotsOf(s.id)[i]?.totalHours ?? 0), 0)
  );
  const round2 = (n: number) => Math.round(n * 100) / 100;

  /** First week column that has no hours yet for this student (1-based). */
  function firstFreeWeek(studentId: string) {
    const slots = slotsOf(studentId);
    let i = 0;
    while (slots[i]) i++;
    return i + 1;
  }

  // Records imported from Excel have no period; only old records that have one show the period fields.
  const editingOld = editingId ? records.find((r) => r.id === editingId) : undefined;
  const showPeriod = !!editingOld?.periodStart;
  // Weeks that actually have a DTR record for the student in the swap dialog.
  const swapWeeks = swap
    ? slotsOf(swap.studentId).flatMap((r, i) => (r ? [i + 1] : []))
    : [];
  const swapFromRec = swap ? slotsOf(swap.studentId)[Number(swap.from) - 1] : undefined;
  const swapToRec = swap ? slotsOf(swap.studentId)[Number(swap.to) - 1] : undefined;

  /** Downloads the students shown (same filters and order) as an Excel file with numbers in the week columns. */
  async function exportExcel() {
    const head = (value: string): CellObject => ({
      value,
      fontWeight: "bold",
      backgroundColor: XLSX_COLORS.header,
      align: "center",
    });
    const num = (value: number, extra: Partial<CellObject> = {}): CellObject => ({
      value,
      type: Number,
      align: "center",
      ...extra,
    });
    const header: Cell[] = [
      head("#"),
      head("Student Name"),
      head("Student No."),
      head("Required Hours"),
      head("Total Hours"),
      head("Status"),
      head("Evaluation"),
      ...Array.from({ length: maxWeeks }, (_, i) => head(`Week ${i + 1}`)),
    ];
    const body: Cell[][] = rows.map((s, idx) => {
      const weeks = slotsOf(s.id);
      const total = hoursOf(s.id);
      const ei = evalInfo(total, evalsOf(s.id));
      const evaluation =
        ei.kind === "ready"
          ? `Ready for evaluation (${ei.milestone} hrs)`
          : ei.done.length > 0
            ? `Evaluated: ${ei.done.map((e) => `${e.milestone} hrs`).join(", ")}`
            : "";
      return [
        num(idx + 1),
        s.name,
        s.studentNo,
        num(s.requiredHours),
        num(round2(total)),
        totalStatus(total, s.requiredHours).label,
        evaluation,
        ...Array.from({ length: maxWeeks }, (_, i): Cell => {
          const r = weeks[i];
          return r ? num(r.totalHours, { backgroundColor: XLSX_COLORS[cellLevel(r.totalHours)] }) : null;
        }),
      ];
    });
    const bold = { fontWeight: "bold", backgroundColor: XLSX_COLORS.total } as const;
    const totals: Cell[] = [
      { value: "", ...bold },
      { value: `Total (${rows.length} student${rows.length === 1 ? "" : "s"})`, ...bold },
      { value: "", ...bold },
      num(sumRequired, bold),
      num(round2(sumTotal), bold),
      { value: "", ...bold },
      { value: "", ...bold },
      ...weekSums.map((n): Cell => (n > 0 ? num(round2(n), bold) : { value: "", ...bold })),
    ];
    try {
      await downloadXlsx(
        `dtr-${section}-${today()}.xlsx`,
        section,
        [header, ...body, totals],
        [5, 30, 16, 14, 12, 14, 28, ...Array.from({ length: maxWeeks }, () => 10)]
      );
    } catch {
      toast("Could not create the Excel file. Please try again.", "error");
    }
  }

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReading(true);
    try {
      const sheets = await readXlsxFile(file);
      const rows: ImportRow[] = [];
      const skippedSheets: string[] = [];
      let weekCount = 0;
      for (const sh of sheets) {
        const parsed = parseDtrSheet(sh.sheet, sh.data as unknown[][]);
        if (!parsed) {
          skippedSheets.push(sh.sheet);
          continue;
        }
        weekCount = Math.max(weekCount, parsed.weekCount);
        rows.push(...parsed.rows);
      }
      if (rows.length === 0) {
        setImp(null);
        setImpError(
          'No DTR table found. The sheet needs "Student Number" and "DTR Hours" column headers.'
        );
        return;
      }
      setImp({ fileName: file.name, weekCount, rows, skippedSheets });
      setImpError("");
      close();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setImp(null);
      setImpError("Could not read that file. Please use an .xlsx file.");
    } finally {
      setReading(false);
    }
  }

  function closeImport() {
    setImp(null);
    setImpError("");
  }

  const plan = imp
    ? buildImportPlan(imp.rows, imp.weekCount, students, records, load<WeeklyReport[]>("ojt_reports", []))
    : null;
  const planChanges = plan
    ? plan.toAdd.length + plan.toUpdate.length + plan.studentFixes.length + plan.reportsToAdd.length
    : 0;

  function confirmImport() {
    if (!plan || planChanges === 0) return;
    if (!isAdmin) {
      setImpError("Only an admin can import DTR records.");
      return;
    }
    if (plan.studentFixes.length > 0) {
      const fix = new Map(plan.studentFixes.map((f) => [f.id, f]));
      save(
        "ojt_students",
        students.map((s) => {
          const f = fix.get(s.id);
          return f ? { ...s, section: f.section, order: f.order } : s;
        })
      );
    }
    if (plan.reportsToAdd.length > 0) {
      save("ojt_reports", [...load<WeeklyReport[]>("ojt_reports", []), ...plan.reportsToAdd]);
    }
    const updated = new Map(plan.toUpdate.map((r) => [r.id, r]));
    const next = [...records.map((r) => updated.get(r.id) ?? r), ...plan.toAdd];
    setRecords(next);
    save(KEY, next);
    toast(
      `Imported ${plan.toAdd.length} new record${plan.toAdd.length === 1 ? "" : "s"}` +
        (plan.toUpdate.length ? `, updated ${plan.toUpdate.length}` : "") +
        "." +
        (plan.studentFixes.length
          ? ` Section and order set for ${plan.studentFixes.length} student${plan.studentFixes.length === 1 ? "" : "s"}.`
          : "") +
        (plan.reportsToAdd.length
          ? ` ${plan.reportsToAdd.length} weekly report${plan.reportsToAdd.length === 1 ? "" : "s"} marked as passed.`
          : "") +
        (plan.duplicates ? ` ${plan.duplicates} were already the same and were skipped.` : "")
    );
    closeImport();
  }

  /** Puts the keyboard focus on the cell at this row and week (both 0-based), like moving around in Excel. */
  function focusCell(row: number, week: number) {
    gridRef.current?.querySelector<HTMLElement>(`[data-r="${row}"][data-c="${week}"]`)?.focus();
  }
  /** Same, but waits a moment so a cell that was just put back on screen exists. */
  function focusCellSoon(row: number, week: number) {
    setTimeout(() => focusCell(row, week), 0);
  }

  /** Keys on a cell that is not being edited: Enter or Space types hours, the arrow keys move to the next cell. */
  function cellKeyDown(e: React.KeyboardEvent<HTMLElement>, studentId: string, row: number, week: number) {
    if (e.target !== e.currentTarget) return; // a key pressed on the Details or Clear button inside the cell
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      startCell(studentId, week);
      return;
    }
    const move = ARROWS[e.key];
    if (!move) return;
    e.preventDefault();
    focusCell(row + move[0], week + move[1]);
  }

  function startCell(studentId: string, week: number) {
    const r = slotsOf(studentId)[week];
    const next = { studentId, week, value: r ? String(r.totalHours) : "" };
    cellRef.current = next;
    setCellEdit(next);
  }

  function changeCell(value: string) {
    if (!cellRef.current) return;
    cellRef.current = { ...cellRef.current, value };
    setCellEdit(cellRef.current);
  }

  function cancelCell() {
    cellRef.current = null;
    setCellEdit(null);
  }

  /**
   * Saves the typed hours. "down" (Enter or Arrow Down) and "up" (Arrow Up) continue typing in the same week
   * of the next or the previous student. Enter on an emptied box (removeIfEmpty) removes the hours.
   */
  function commitCell(move: "none" | "down" | "up", removeIfEmpty = false) {
    const ce = cellRef.current;
    if (!ce) return; // already saved (Enter fires blur right after)
    cancelCell();
    const text = ce.value.trim();
    const rec = slotsOf(ce.studentId)[ce.week];
    if (text === "") {
      // An emptied box + Enter means "remove these hours" (asks first). Clicking away just leaves it as is.
      if (rec && removeIfEmpty) {
        askDelete(rec.id);
        return;
      }
    } else {
      const hours = Number(text);
      if (!(hours > 0) || hours > 168) {
        toast("Hours must be more than 0 and not more than 168.", "error");
        return;
      }
      if (rec) {
        if (hours !== rec.totalHours) {
          if (rec.periodStart && hours > (daysBetween(rec.periodStart, rec.periodEnd) + 1) * 24) {
            toast("That is more hours than the period allows. Use the details button.", "error");
            return;
          }
          const next = records.map((r) => (r.id === rec.id ? { ...r, totalHours: hours } : r));
          setRecords(next);
          save(KEY, next);
        }
        // Grid edits hours only; don't re-sync here or a manually cleared report would come back.
      } else {
        const created: DtrRecord = {
          id: crypto.randomUUID(),
          studentId: ce.studentId,
          periodStart: "",
          periodEnd: "",
          totalHours: hours,
          dateRecorded: today(),
          weekNo: ce.week + 1,
        };
        const next = [...records, created];
        setRecords(next);
        save(KEY, next);
        // New DTR entry has a date, so mark that week as passed automatically.
        syncReportDate(ce.studentId, ce.week + 1, created.dateRecorded);
      }
    }
    if (move !== "none") {
      const i = rows.findIndex((x) => x.id === ce.studentId);
      const target = rows[move === "down" ? i + 1 : i - 1];
      if (target) startCell(target.id, ce.week);
      else focusCellSoon(i, ce.week); // first or last student: stay on this cell
    }
  }

  function openAdd(studentId: string) {
    setImp(null);
    setEditingId(null);
    setForm(blank(studentId, studentId ? String(firstFreeWeek(studentId)) : ""));
    setError("");
    setOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openEdit(r: DtrRecord) {
    setEditingId(r.id);
    setForm({
      studentId: r.studentId,
      week: String(r.weekNo ?? slotsOf(r.studentId).findIndex((x) => x?.id === r.id) + 1),
      periodStart: r.periodStart,
      periodEnd: r.periodEnd,
      totalHours: String(r.totalHours),
      dateRecorded: r.dateRecorded,
    });
    setError("");
    setOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function close() {
    setOpen(false);
    setEditingId(null);
    setError("");
  }

  function openSwap(studentId: string, week: number) {
    if (!isAdmin) {
      toast("Only an admin can change DTR dates.", "error");
      return;
    }
    setSwap({ studentId, from: String(week), to: "" });
    setSwapError("");
  }

  function closeSwap() {
    setSwap(null);
    setSwapError("");
  }

  /**
   * Exchanges two whole week entries (hours + date + period) without touching the record IDs,
   * student, or week numbers. The paired Weekly Report dates follow the DTR dates.
   */
  function swapDates() {
    if (!swap) return;
    const a = Number(swap.from);
    const b = Number(swap.to);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1 || a === b) {
      setSwapError("Choose two different weeks.");
      return;
    }
    const recA = slotsOf(swap.studentId)[a - 1];
    const recB = slotsOf(swap.studentId)[b - 1];
    if (!recA || !recB) {
      setSwapError("Both weeks need a DTR record to swap.");
      return;
    }
    const next = records.map((r) => {
      if (r.id === recA.id) return { ...r, ...entryOf(recB) };
      if (r.id === recB.id) return { ...r, ...entryOf(recA) };
      return r;
    });
    setRecords(next);
    save(KEY, next);
    syncReportWeeks(swap.studentId, next, [a, b]);
    toast(`Week ${a} and Week ${b} entries swapped. Weekly Report dates updated.`);
    closeSwap();
  }

  function submit() {
    if (!isAdmin) {
      setError("Only an admin can change DTR records.");
      return;
    }

    const { studentId, week, periodStart, periodEnd, totalHours, dateRecorded } = form;
    const dateOptional = !!editingOld && !editingOld.dateRecorded;
    if (!studentId || !week || !totalHours || (!dateOptional && !dateRecorded)) {
      setError("Please fill in the student, week, total hours, and date recorded.");
      return;
    }
    const weekNo = Number(week);
    if (!Number.isInteger(weekNo) || weekNo < 1) {
      setError("Week must be a whole number, 1 or higher.");
      return;
    }
    const taken = slotsOf(studentId)[weekNo - 1];
    if (taken && taken.id !== editingId) {
      setError(`This student already has hours in Week ${weekNo}. Click that cell in the grid to change it.`);
      return;
    }
    const hours = Number(totalHours);
    if (!(hours > 0) || hours > 168) {
      setError("Total hours must be more than 0 and not more than 168.");
      return;
    }
    if (showPeriod) {
      if (!periodStart !== !periodEnd) {
        setError("Fill in both period dates, or leave both blank.");
        return;
      }
      if (periodStart && periodEnd) {
        if (periodEnd < periodStart) {
          setError("Period end cannot be before period start.");
          return;
        }
        const maxHours = (daysBetween(periodStart, periodEnd) + 1) * 24;
        if (hours > maxHours) {
          setError(`Total hours cannot be more than ${maxHours} for this period.`);
          return;
        }
        const overlaps = records.some(
          (r) =>
            r.id !== editingId &&
            r.studentId === studentId &&
            r.periodStart &&
            r.periodStart <= periodEnd &&
            periodStart <= r.periodEnd
        );
        if (overlaps) {
          setError("This period overlaps with an existing record for this student.");
          return;
        }
      }
    }

    const data = {
      studentId,
      weekNo,
      periodStart: showPeriod ? periodStart : "",
      periodEnd: showPeriod ? periodEnd : "",
      totalHours: hours,
      dateRecorded,
    };
    const saved = editingId
      ? records.map((r) => (r.id === editingId ? { ...r, ...data } : r))
      : [...records, { id: crypto.randomUUID(), ...data }];
    // The date the admin just entered decides which week the paper belongs to. Put every dated
    // week of this student in order automatically, moving hours and period with each paper.
    const { next, changes } = autoOrderStudent(saved, studentId);
    setRecords(next);
    save(KEY, next);
    syncReportWeeks(studentId, next, [weekNo, ...changes.map((c) => c.week)]);
    toast(
      changes.length
        ? "DTR saved. Week entries were put in order by date."
        : editingId
          ? "DTR record saved."
          : "DTR record added."
    );
    close();
  }

  /** Opens the "Remove these hours?" popup. Nothing is removed until it is confirmed. */
  function askDelete(id: string) {
    if (!isAdmin) {
      toast("Only an admin can change DTR records.", "error");
      return;
    }
    if (!records.some((r) => r.id === id)) return;
    setDelRecId(id);
  }

  function doDelete(id: string) {
    const next = records.filter((r) => r.id !== id);
    setRecords(next);
    save(KEY, next);
    setDelRecId(null);
    toast("Hours removed.");
    if (editingId === id) close();
  }

  function evalsOf(studentId: string) {
    return evals.filter((e) => e.studentId === studentId);
  }

  function askEval(kind: "mark" | "undo", studentId: string, milestone: number) {
    if (!isAdmin) {
      toast("Only an admin can change evaluations.", "error");
      return;
    }
    // Suggest the week in which the student reached this milestone.
    const week = crossingWeek(recordsOf(studentId), milestone);
    setEvalDialog({ kind, studentId, milestone, week: week ? String(week) : "" });
  }

  function doEval() {
    if (!evalDialog) return;
    const { kind, studentId, milestone, week } = evalDialog;
    let next: Evaluation[];
    if (kind === "mark") {
      if (evals.some((e) => e.studentId === studentId && e.milestone === milestone)) {
        setEvalDialog(null);
        return;
      }
      const weekNo = Number(week);
      if (!Number.isInteger(weekNo) || weekNo < 1) {
        toast("Week must be a whole number, 1 or higher.", "error");
        return;
      }
      next = [
        ...evals,
        { id: crypto.randomUUID(), studentId, milestone, weekNo, evaluatedOn: today() },
      ];
    } else {
      next = evals.filter((e) => !(e.studentId === studentId && e.milestone === milestone));
    }
    setEvals(next);
    save(EVAL_KEY, next);
    setEvalDialog(null);
    toast(kind === "mark" ? "Marked as evaluated." : "Evaluation undone.");
  }

  if (!isAdmin) {
    return (
      <div className="card">
        <h1>Daily Time Record</h1>
        <p>You do not have access to this page.</p>
      </div>
    );
  }

  if (students.length === 0) {
    return (
      <div className="card">
        <h1>Daily Time Record</h1>
        <EmptyState title="No students yet" hint="Add a student first in the Students tab." />
      </div>
    );
  }

  const delRec = delRecId ? records.find((r) => r.id === delRecId) : undefined;
  const delStudent = delRec ? students.find((s) => s.id === delRec.studentId) : undefined;

  return (
    <>
      {imp && plan && (
        <div className="card">
          <h1>Import from Excel</h1>
          <p className="muted">
            {imp.fileName}: {imp.rows.length} student rows, {imp.weekCount} week column
            {imp.weekCount === 1 ? "" : "s"}.
            {imp.skippedSheets.length > 0 && ` Skipped sheet(s) without a DTR table: ${imp.skippedSheets.join(", ")}.`}
          </p>
          <p>
            Copied exactly as in the Excel: each student's hours and report date go to the same Week
            column. No period is added.
          </p>
          <p className="muted">
            {plan.weekCounts.map((n, i) => `Week ${i + 1}: ${n} entries`).join(" · ")}
          </p>

          <div className="import-summary">
            <p>
              <strong>{plan.toAdd.length}</strong> new record{plan.toAdd.length === 1 ? "" : "s"} to
              import
              {plan.toUpdate.length > 0 && `, ${plan.toUpdate.length} to update (changed in the Excel)`}
              {plan.duplicates > 0 && `, ${plan.duplicates} already the same (skipped)`}
              {plan.errors.length > 0 && `, ${plan.errors.length} with errors (not imported)`}.
            </p>
            {plan.studentFixes.length > 0 && (
              <p>
                Section (ITE401-403) and Excel order will be set for{" "}
                <strong>{plan.studentFixes.length}</strong> student
                {plan.studentFixes.length === 1 ? "" : "s"}.
              </p>
            )}
            {plan.reportsToAdd.length > 0 && (
              <p>
                <strong>{plan.reportsToAdd.length}</strong> weekly report
                {plan.reportsToAdd.length === 1 ? "" : "s"} will be marked as passed (from the Weekly
                Report dates in the Excel).
              </p>
            )}
            {plan.missing.length > 0 && (
              <details>
                <summary>
                  {plan.missing.length} student{plan.missing.length === 1 ? "" : "s"} not found in the
                  system (use Import Students in the Students tab first)
                </summary>
                <ul>
                  {plan.missing.slice(0, 50).map((m) => (
                    <li key={m.studentNo}>
                      {m.studentNo} {m.name && `- ${m.name}`}
                    </li>
                  ))}
                  {plan.missing.length > 50 && <li>...and {plan.missing.length - 50} more</li>}
                </ul>
              </details>
            )}
            {plan.errors.length > 0 && (
              <details>
                <summary>Rows with errors</summary>
                <ul>
                  {plan.errors.slice(0, 50).map((er, i) => (
                    <li key={i}>
                      {er.label}: {er.reason}
                    </li>
                  ))}
                  {plan.errors.length > 50 && <li>...and {plan.errors.length - 50} more</li>}
                </ul>
              </details>
            )}
          </div>

          <button
            className="btn-add"
            onClick={confirmImport}
            disabled={planChanges === 0}
          >
            {plan.toAdd.length + plan.toUpdate.length > 0
              ? `Import ${plan.toAdd.length + plan.toUpdate.length} record${plan.toAdd.length + plan.toUpdate.length === 1 ? "" : "s"}`
              : "Apply changes"}
          </button>
          <button className="btn-link" onClick={closeImport}>
            Cancel
          </button>
        </div>
      )}

      {open && (
        <div className="card">
          <h1>{editingId ? "Edit DTR Record" : "Add DTR Record"}</h1>
          <p className="muted">
            Saving a date automatically puts this student's dated weeks in order: earliest date in
            Week 1, next in Week 2, and so on. Hours and reports follow the paper.
          </p>
          <div className="form-grid">
            <label>
              Student ({section})
              <select
                value={form.studentId}
                onChange={(e) => {
                  const id = e.target.value;
                  setForm({
                    ...form,
                    studentId: id,
                    week: editingId || !id ? form.week : String(firstFreeWeek(id)),
                  });
                }}
              >
                <option value="">Select a student</option>
                {/* Only the students of the selected section tab (plus the one being edited) */}
                {sortedStudents
                  .filter((s) => sectionOf(s) === section || s.id === form.studentId)
                  .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.studentNo})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Week
              <input
                type="number"
                min="1"
                step="1"
                value={form.week}
                onChange={(e) => setForm({ ...form, week: e.target.value })}
              />
            </label>
            {showPeriod && (
              <>
                <label>
                  Period From
                  <input
                    type="date"
                    value={form.periodStart}
                    onChange={(e) => setForm({ ...form, periodStart: e.target.value })}
                  />
                </label>
                <label>
                  Period To
                  <input
                    type="date"
                    value={form.periodEnd}
                    onChange={(e) => setForm({ ...form, periodEnd: e.target.value })}
                  />
                </label>
              </>
            )}
            <label>
              Total Hours
              <input
                type="number"
                min="0"
                step="any"
                value={form.totalHours}
                onChange={(e) => setForm({ ...form, totalHours: e.target.value })}
              />
            </label>
            <label>
              Date Recorded
              <input
                type="date"
                value={form.dateRecorded}
                onChange={(e) => setForm({ ...form, dateRecorded: e.target.value })}
              />
            </label>
          </div>
          {error && <p className="error">{error}</p>}
          <button className="btn-add" onClick={submit}>
            {editingId ? "Save Changes" : "Add Record"}
          </button>
          <button className="btn-link" onClick={close}>
            Cancel
          </button>
          {editingId && (
            <button className="btn-danger" onClick={() => askDelete(editingId)}>
              Delete
            </button>
          )}
        </div>
      )}

      {swap && (
        <div className="card">
          <h1>Swap DTR weeks</h1>
          <p className="muted">
            Exchanges two whole week entries — hours, date, and period range — while record IDs,
            student, and week numbers stay the same. The Weekly Report dates follow the new dates.
          </p>
          <div className="form-grid">
            <label>
              Student
              <input
                className="input"
                value={
                  students.find((s) => s.id === swap.studentId)?.name ?? "Unknown student"
                }
                readOnly
              />
            </label>
            <label>
              Week A
              <select
                value={swap.from}
                onChange={(e) => setSwap({ ...swap, from: e.target.value })}
              >
                {swapWeeks.map((w) => (
                  <option key={w} value={w}>Week {w}</option>
                ))}
              </select>
            </label>
            <label>
              Week B
              <select
                value={swap.to}
                onChange={(e) => setSwap({ ...swap, to: e.target.value })}
              >
                <option value="">Choose a week</option>
                {swapWeeks.map((w) => (
                  <option key={w} value={w}>Week {w}</option>
                ))}
              </select>
            </label>
          </div>
          {swapFromRec && swapToRec && (
            <p className="muted">
              Week {swap.from} ({formatDate(swapFromRec.dateRecorded)}, {swapFromRec.totalHours}{" "}
              hrs) &rarr; will get Week {swap.to}'s entry ({formatDate(swapToRec.dateRecorded)},{" "}
              {swapToRec.totalHours} hrs) &middot; Week {swap.to} &rarr; will get Week {swap.from}'s
              entry.
            </p>
          )}
          {swapError && <p className="error">{swapError}</p>}
          <button className="btn-add" onClick={swapDates}>
            Swap weeks
          </button>
          <button className="btn-link" onClick={closeSwap}>
            Cancel
          </button>
        </div>
      )}

      <div className="card grid-card print-landscape">
        <div className="page-head">
          <h1>Daily Time Record</h1>
          <div className="head-actions no-print">
            <input
              className="input dtr-search"
              type="search"
              placeholder="Search student..."
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setFocusId(null);
              }}
            />
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx"
              style={{ display: "none" }}
              onChange={onPickFile}
            />
            <button
              className="btn-secondary"
              title="Remove the last empty week column"
              disabled={!canRemoveWeek}
              onClick={() => setExtra(maxWeeks - 1)}
            >
              &minus; Week
            </button>
            <button
              className="btn-secondary"
              title="Add a week column"
              onClick={() => setExtra(maxWeeks + 1)}
            >
              + Week
            </button>
            <button
              className="btn-link"
              onClick={() => fileRef.current?.click()}
              disabled={reading}
            >
              {reading ? "Reading..." : "Import Excel"}
            </button>
            <button className="btn-link" onClick={exportExcel}>
              Export Excel
            </button>
            <button className="btn-link" onClick={() => window.print()}>
              Print
            </button>
            <button className="btn-add" onClick={() => openAdd("")}>
              Add DTR
            </button>
          </div>
        </div>

        <PrintHeader
          title="Daily Time Record"
          subtitle={`Section ${section}  |  ${rows.length} student${rows.length === 1 ? "" : "s"}  |  Printed ${formatDate(today())}`}
        />

        <div className="pager section-tabs no-print">
          {sections.map((sec) => (
            <button
              key={sec}
              className={sec === section ? "active" : ""}
              onClick={() => {
                setSectionPick(sec);
                setFilter("");
                setFocusId(null);
                // A new record must belong to the section you just picked.
                if (open && !editingId) setForm((f) => ({ ...f, studentId: "" }));
              }}
            >
              {sec} ({students.filter((s) => sectionOf(s) === sec).length})
            </button>
          ))}
        </div>

        <div className="dtr-filters no-print">
          <label>
            Sort
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="excel">Excel order</option>
              <option value="name">Name (A-Z)</option>
              <option value="hours-desc">Hours (high to low)</option>
              <option value="hours-asc">Hours (low to high)</option>
            </select>
          </label>
          <label>
            Show
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All students</option>
              <option value="completed">Completed</option>
              <option value="notyet">Not yet completed</option>
              <option value="ready">Ready for evaluation</option>
              <option value="attention">Needs attention</option>
            </select>
          </label>
          <span className="muted">
            Showing {rows.length} of {inSection.length}
          </span>
        </div>

        <div className="dtr-legend no-print">
          <span>
            <i className="swatch swatch-full" />
            {WEEK_TARGET}+ hrs
          </span>
          <span>
            <i className="swatch swatch-part" />
            {WEEK_TARGET / 2}-{WEEK_TARGET - 0.01} hrs
          </span>
          <span>
            <i className="swatch swatch-low" />
            under {WEEK_TARGET / 2} hrs
          </span>
        </div>

        {impError && !imp && <p className="error">{impError}</p>}
        {reading && (
          <div className="inline-status no-print">
            <div className="spinner" role="status" aria-label="Loading" />
            <span>Reading Excel file...</span>
          </div>
        )}

        <div
          className="dtr-grid-wrap"
          ref={gridRef}
          // Keeps a cell reached with the arrow keys from hiding under the sticky columns and rows.
          style={{ scrollPaddingLeft: 220, scrollPaddingTop: 44, scrollPaddingBottom: 56 }}
        >
          <table className="dtr-grid">
            <thead>
              <tr>
                <th className="col-n">#</th>
                <th className="col-name">Student Name</th>
                <th>Student No.</th>
                <th>School Activities</th>
                <th>Total Hours</th>
                {Array.from({ length: maxWeeks }, (_, i) => (
                  <th key={i}>Week {i + 1}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={maxWeeks + 5}>No students in this section match your search.</td>
                </tr>
              )}
              {rows.map((s, rowIdx) => {
                const weeks = slotsOf(s.id);
                const total = recordsOf(s.id).reduce((sum, r) => sum + r.totalHours, 0);
                const pct =
                  s.requiredHours > 0 ? Math.min(100, (total / s.requiredHours) * 100) : 0;
                const done = s.requiredHours > 0 && total >= s.requiredHours;
                const att = attentionOf(recordsOf(s.id));
                const st = totalStatus(total, s.requiredHours);
                const ei = evalInfo(total, evalsOf(s.id));
                return (
                  <tr key={s.id} className={s.id === focusId ? "row-focus" : undefined}>
                    <td className="col-n">{rowIdx + 1}</td>
                    <td className="col-name">
                      {s.name}
                      {att.kind === "stale" && (
                        <span className="tag-warn" title={`Last record ${att.days} days ago`}>
                          No record in {STALE_DAYS}+ days
                        </span>
                      )}
                    </td>
                    <td>{s.studentNo}</td>
                    <td className="dtr-total">
                      <div>
                        {round2(actHoursOf(s))} / {actRequiredOf(s)} hrs
                      </div>
                      <div className="dtr-progress" aria-hidden="true">
                        <div
                          className={
                            actHoursOf(s) >= actRequiredOf(s)
                              ? "dtr-progress-bar done"
                              : "dtr-progress-bar"
                          }
                          style={{
                            width: `${Math.min(
                              100,
                              (actHoursOf(s) / actRequiredOf(s)) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </td>
                    <td className={ei.kind === "ready" ? "dtr-total eval-ready" : "dtr-total"}>
                      <div>
                        {total}
                        {s.requiredHours > 0 && ` / ${s.requiredHours}`} hrs
                        <span className={`chip chip-${st.kind}`}>{st.label}</span>
                      </div>
                      {s.requiredHours > 0 && (
                        <div className="dtr-progress" aria-hidden="true">
                          <div
                            className={done ? "dtr-progress-bar done" : "dtr-progress-bar"}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                      {ei.done.map((e, idx) => (
                        <div className="eval-line eval-line-done" key={e.id}>
                          &#10003; Evaluated ({e.milestone} hrs)
                          {evalDate(e) && ` · ${evalDate(e)}`}
                          {idx === ei.done.length - 1 && (
                            <button
                              className="cell-detail danger no-print"
                              title="Undo this evaluation"
                              onClick={() => askEval("undo", s.id, e.milestone)}
                            >
                              Undo
                            </button>
                          )}
                        </div>
                      ))}
                      {ei.kind === "ready" && (
                        <div className="eval-line eval-line-ready">
                          <strong>Ready for evaluation</strong>
                          <span> ({evalLabel(ei.milestone)}, {ei.milestone} hrs)</span>
                          <div className="eval-actions no-print">
                            <button
                              className="cell-detail"
                              onClick={() => askEval("mark", s.id, ei.milestone)}
                            >
                              Mark as evaluated
                            </button>
                          </div>
                        </div>
                      )}
                      {ei.kind === "waiting" && ei.done.length > 0 && (
                        <div className="eval-line eval-line-next">
                          Next evaluation: {ei.milestone} hrs
                        </div>
                      )}
                    </td>
                    {Array.from({ length: maxWeeks }, (_, i) => {
                      const r = weeks[i];
                      const editingThis = cellEdit?.studentId === s.id && cellEdit.week === i;
                      if (editingThis) {
                        return (
                          <td key={i} className="dtr-cell dtr-cell-editing" data-r={rowIdx} data-c={i}>
                            <input
                              className="cell-input"
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              autoFocus
                              value={cellEdit.value}
                              placeholder="hours"
                              onChange={(e) => changeCell(e.target.value)}
                              onFocus={(e) => e.target.select()}
                              onBlur={() => {
                                // Ignore the blur caused by moving down to the next cell.
                                const cur = cellRef.current;
                                if (cur && cur.studentId === s.id && cur.week === i) commitCell("none");
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitCell("down", true);
                                } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                                  e.preventDefault(); // don't let the number box count up or down
                                  commitCell(e.key === "ArrowDown" ? "down" : "up");
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  cancelCell();
                                  focusCellSoon(rowIdx, i);
                                }
                              }}
                            />
                          </td>
                        );
                      }
                      return r ? (
                        <td
                          key={i}
                          className={`dtr-cell dtr-cell-filled cell-${cellLevel(r.totalHours)}`}
                          tabIndex={0}
                          data-r={rowIdx}
                          data-c={i}
                          title="Click to type new hours"
                          onClick={() => startCell(s.id, i)}
                          onKeyDown={(e) => cellKeyDown(e, s.id, rowIdx, i)}
                        >
                          <div className="dtr-week-cell">
                            <strong>{r.totalHours} hrs</strong>
                            {r.periodStart && <span>{formatPeriod(r.periodStart, r.periodEnd)}</span>}
                            {r.dateRecorded && (
                              <small>
                                {r.periodStart ? "Recorded" : "Report"} {formatDate(r.dateRecorded)}
                              </small>
                            )}
                            <div className="cell-actions no-print">
                              <button
                                className="cell-detail"
                                title="Edit details (dates) or delete"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEdit(r);
                                }}
                              >
                                Details
                              </button>
                              <button
                                className="cell-detail"
                                title="Swap this week's entry with another week"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openSwap(s.id, i + 1);
                                }}
                              >
                                Swap weeks
                              </button>
                              <button
                                className="cell-detail danger"
                                title="Remove these hours"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  askDelete(r.id);
                                }}
                              >
                                Clear
                              </button>
                            </div>
                          </div>
                        </td>
                      ) : (
                        <td
                          key={i}
                          className="dtr-cell dtr-cell-empty"
                          title="Click to type hours"
                          tabIndex={0}
                          data-r={rowIdx}
                          data-c={i}
                          onClick={() => startCell(s.id, i)}
                          onKeyDown={(e) => cellKeyDown(e, s.id, rowIdx, i)}
                        >
                          <span className="muted">—</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="dtr-totals">
                  <td className="col-n"></td>
                  <td className="col-name">Total ({rows.length} students)</td>
                  <td></td>
                  <td className="dtr-total">
                    {round2(sumActivities)}
                    {sumActivitiesRequired > 0 && ` / ${sumActivitiesRequired}`} hrs
                  </td>
                  <td className="dtr-total">
                    {round2(sumTotal)}
                    {sumRequired > 0 && ` / ${sumRequired}`} hrs
                  </td>
                  {weekSums.map((n, i) => (
                    <td key={i}>{n > 0 ? `${round2(n)} hrs` : "—"}</td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {evalDialog && (
        <ConfirmDialog
          danger={evalDialog.kind === "undo"}
          title={evalDialog.kind === "mark" ? "Mark as evaluated?" : "Undo evaluation?"}
          message={
            <>
              {evalDialog.kind === "mark" ? (
                <>
                  <strong>{students.find((s) => s.id === evalDialog.studentId)?.name}</strong> will be
                  marked as evaluated for the {evalLabel(evalDialog.milestone)} (
                  {evalDialog.milestone} hrs), dated today.
                </>
              ) : (
                <>
                  Remove the evaluated mark of{" "}
                  <strong>{students.find((s) => s.id === evalDialog.studentId)?.name}</strong> for the{" "}
                  {evalLabel(evalDialog.milestone)} ({evalDialog.milestone} hrs)? They will show as
                  ready for evaluation again.
                </>
              )}
            </>
          }
          confirmLabel={evalDialog.kind === "mark" ? "Mark as evaluated" : "Undo evaluation"}
          confirmDisabled={
            evalDialog.kind === "mark" &&
            !(Number.isInteger(Number(evalDialog.week)) && Number(evalDialog.week) >= 1)
          }
          onConfirm={doEval}
          onCancel={() => setEvalDialog(null)}
        >
          {evalDialog.kind === "mark" && (
            <label className="block-label">
              Evaluated in week (shown in green on the student's DTR)
              <input
                className="input"
                type="number"
                min="1"
                step="1"
                autoFocus
                value={evalDialog.week}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setEvalDialog({ ...evalDialog, week: e.target.value })}
              />
            </label>
          )}
        </ConfirmDialog>
      )}

      {delRec && (
        <ConfirmDialog
          danger
          title="Remove these hours?"
          message={
            <>
              Remove <strong>{delRec.totalHours} hrs</strong>
              {delStudent && (
                <>
                  {" "}
                  for <strong>{delStudent.name}</strong>
                </>
              )}
              ? This cannot be undone.
            </>
          }
          confirmLabel="Remove hours"
          onConfirm={() => doDelete(delRec.id)}
          onCancel={() => setDelRecId(null)}
        />
      )}
    </>
  );
}