import { useState } from "react";
import { load, save, formatDate } from "../../lib/storage";
import PrintHeader from "../../components/PrintHeader";
import type { Student, WeeklyReport, DtrRecord } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import { toast } from "../../lib/toast";
import { useSection } from "../../lib/useSection";
import { useStudentFocus } from "../../lib/useStudentFocus";
import { useDataRefresh } from "../../lib/useDataVersion";
import { useDirty } from "../../lib/useDirty";
import { parseTypedDate } from "../../lib/dateInput";
import ConfirmDialog from "../../components/ConfirmDialog";
import { downloadXlsx, XLSX_COLORS } from "../../lib/dtrImport";
import type { Cell, CellObject } from "write-excel-file/browser";
import EmptyState from "../../components/EmptyState";

const KEY = "ojt_reports";
const WEEKS_KEY = "ojt_report_weeks"; // how many week columns the admin wants to see (remembered)
const NO_SECTION = "No section";
const today = () => new Date().toLocaleDateString("en-CA");

type Editing = { studentId: string; week: number; date: string; text: string };

export default function AdminReports() {
  const isAdmin = getCurrentAccount()?.role === "admin";
  const students = load<Student[]>("ojt_students", []);
  const dtr = load<DtrRecord[]>("ojt_dtr_records", []);
  const [all, setAll] = useState<WeeklyReport[]>(() => load(KEY, []));
  const [search, setSearch] = useState("");
  // The student the global search jumped to, highlighted in the grid.
  const [focusId, setFocusId] = useState<string | null>(null);
  const [extra, setExtraState] = useState(() => load<number>(WEEKS_KEY, 0));
  const setExtra = (n: number) => {
    setExtraState(n);
    save(WEEKS_KEY, n);
  };
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState("");
  // The report waiting for "Mark as not passed?" confirmation
  // Today as YYYY-MM-DD (local time) for the printed header
  const printedOn = today();
  const [clearTarget, setClearTarget] = useState<WeeklyReport | null>(null);

  // Pick up reports saved elsewhere. Paused while a report is being edited.
  useDataRefresh(() => setAll(load(KEY, [])));
  useDirty("admin-reports", !!editing);

  const sectionOf = (st: Student) => st.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [section, setSectionPick] = useSection(sections);
  useStudentFocus((id) => {
    const st = students.find((student) => student.id === id);
    if (!st) return;
    setSectionPick(sectionOf(st));
    setSearch(st.studentNo.trim() || st.name);
    setFocusId(id);
  });

  // Week columns: as many as the data needs, plus any the admin added with "+ Week".
  const dataMax = Math.max(0, ...all.map((r) => r.weekNo), ...dtr.map((r) => r.weekNo ?? 0));
  const weekCount = Math.max(1, dataMax, extra);
  // A column can only be removed when it is one the admin added and nobody has data in it.
  const canRemoveWeek = weekCount > Math.max(1, dataMax);

  const q = search.trim().toLowerCase();
  const rows = students
    .filter((st) => sectionOf(st) === section)
    .filter((st) => !q || st.name.toLowerCase().includes(q) || st.studentNo.toLowerCase().includes(q))
    .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name));

  const reportOf = (studentId: string, week: number) =>
    all.find((r) => r.studentId === studentId && r.weekNo === week);
  const passedBy = (studentId: string) =>
    Array.from({ length: weekCount }, (_, i) => i + 1).filter((w) => reportOf(studentId, w)).length;

  /** Downloads the students shown as an Excel file: the date passed, or "Not passed", for every week. */
  async function exportExcel() {
    const head = (value: string): CellObject => ({
      value,
      fontWeight: "bold",
      backgroundColor: XLSX_COLORS.header,
      align: "center",
    });
    const weeks = Array.from({ length: weekCount }, (_, i) => i + 1);
    const header: Cell[] = [
      head("#"),
      head("Student Name"),
      head("Student No."),
      head("Passed"),
      ...weeks.map((w) => head(`Week ${w}`)),
    ];
    const body: Cell[][] = rows.map((st, idx) => [
      { value: idx + 1, type: Number, align: "center" },
      st.name,
      st.studentNo,
      { value: passedBy(st.id), type: Number, align: "center" },
      ...weeks.map((w): Cell => {
        const r = reportOf(st.id, w);
        if (!r) {
          return {
            value: "Not passed",
            align: "center",
            textColor: XLSX_COLORS.red,
            backgroundColor: XLSX_COLORS.low,
          };
        }
        const when = r.submittedOn || r.weekEnd;
        return {
          value: when ? formatDate(when) : "Passed",
          align: "center",
          backgroundColor: XLSX_COLORS.full,
        };
      }),
    ]);
    const bold = { fontWeight: "bold", backgroundColor: XLSX_COLORS.total } as const;
    const totals: Cell[] = [
      { value: "", ...bold },
      { value: `Passed (${rows.length} student${rows.length === 1 ? "" : "s"})`, ...bold },
      { value: "", ...bold },
      { value: "", ...bold },
      ...weeks.map((w): Cell => ({
        value: rows.filter((st) => reportOf(st.id, w)).length,
        type: Number,
        align: "center",
        ...bold,
      })),
    ];
    try {
      await downloadXlsx(
        `weekly-reports-${section}-${today()}.xlsx`,
        section,
        [header, ...body, totals],
        [5, 30, 16, 10, ...weeks.map(() => 16)]
      );
    } catch {
      toast("Could not create the Excel file. Please try again.", "error");
    }
  }

  function persist(next: WeeklyReport[]) {
    setAll(next);
    save(KEY, next);
  }

  function markPassed(st: Student, week: number) {
    if (!isAdmin) {
      toast("Only an admin can change weekly reports.", "error");
      return;
    }
    if (reportOf(st.id, week)) return;
    persist([
      ...all,
      {
        id: crypto.randomUUID(),
        studentId: st.id,
        weekNo: week,
        weekStart: "",
        weekEnd: "",
        accomplishments: "",
        submittedOn: today(),
      },
    ]);
    toast(`${st.name}: Week ${week} marked as passed.`);
  }

  /** Opens the confirmation popup. Nothing changes until it is confirmed. */
  function askClear(r: WeeklyReport) {
    if (!isAdmin) {
      toast("Only an admin can change weekly reports.", "error");
      return;
    }
    setClearTarget(r);
  }

  function doClear(r: WeeklyReport) {
    persist(all.filter((x) => x.id !== r.id));
    setClearTarget(null);
    setEditing(null);
    toast("Marked as not passed.");
  }

  function openDetails(st: Student, week: number) {
    const r = reportOf(st.id, week);
    if (!r) return;
    setEditing({
      studentId: st.id,
      week,
      date: formatDate(r.submittedOn || r.weekEnd || today()),
      text: r.accomplishments,
    });
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function saveDetails() {
    if (!editing) return;
    if (!isAdmin) {
      setError("Only an admin can change weekly reports.");
      return;
    }
    const when = parseTypedDate(editing.date);
    if (!when) {
      setError("Can't read that date. Try Nov 26, 2026 or 11/26/2026.");
      return;
    }
    persist(
      all.map((r) =>
        r.studentId === editing.studentId && r.weekNo === editing.week
          ? { ...r, submittedOn: when, accomplishments: editing.text.trim() }
          : r
      )
    );
    setEditing(null);
    toast("Weekly report saved.");
  }

  if (students.length === 0) {
    return (
      <div className="card">
        <h1>Weekly Reports</h1>
        <EmptyState title="No students yet" hint="Add a student first in the Students tab." />
      </div>
    );
  }

  const editStudent = editing ? students.find((s) => s.id === editing.studentId) : undefined;
  const editReport = editing ? reportOf(editing.studentId, editing.week) : undefined;
  const typedIso = editing ? parseTypedDate(editing.date) : "";
  const clearStudent = clearTarget ? students.find((s) => s.id === clearTarget.studentId) : undefined;

  return (
    <>
      {editing && editStudent && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Weekly report details"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(null);
            }}
          >
            <h2>Week {editing.week}</h2>
            <p className="muted">{editStudent.name}</p>
            <label className="block-label">
              Date passed (type it)
              <input
                className="input"
                autoFocus
                placeholder="e.g. Nov 26, 2026 or 11/26/2026"
                value={editing.date}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveDetails();
                }}
              />
              <span className={typedIso ? "date-preview" : "date-preview bad"}>
                {typedIso
                  ? formatDate(typedIso)
                  : editing.date.trim()
                    ? "Can't read this date"
                    : "Type the date"}
              </span>
            </label>
            <label className="block-label">
              Accomplishments (optional)
              <textarea
                rows={4}
                value={editing.text}
                onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              />
            </label>
            {error && <p className="error">{error}</p>}
            <div className="modal-actions">
              <button className="btn-add" onClick={saveDetails} disabled={!typedIso}>
                Save
              </button>
              <button className="btn-secondary" onClick={() => setEditing(null)}>
                Cancel
              </button>
              {editReport && (
                <button className="btn-danger" onClick={() => askClear(editReport)}>
                  Mark as not passed
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="card grid-card print-landscape">
        <div className="page-head">
          <h1>Weekly Reports</h1>
          <div className="head-actions">
            <input
              className="input dtr-search"
              type="search"
              placeholder="Search student..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setFocusId(null);
              }}
            />
            <button
              className="btn-secondary"
              title="Remove the last empty week column"
              disabled={!canRemoveWeek}
              onClick={() => setExtra(weekCount - 1)}
            >
              &minus; Week
            </button>
            <button
              className="btn-secondary"
              title="Add a week column"
              onClick={() => setExtra(weekCount + 1)}
            >
              + Week
            </button>
            <button className="btn-secondary" onClick={exportExcel}>
              Export Excel
            </button>
            <button className="btn-secondary" onClick={() => window.print()}>
              Print
            </button>
          </div>
        </div>

        <PrintHeader
          title="Weekly Report Submissions"
          subtitle={`Section ${section}  |  ${rows.length} student${rows.length === 1 ? "" : "s"}  |  Printed ${formatDate(printedOn)}`}
        />

        <div className="pager section-tabs no-print">
          {sections.map((sec) => (
            <button
              key={sec}
              className={sec === section ? "active" : ""}
              onClick={() => {
                setSectionPick(sec);
                setSearch("");
                setFocusId(null);
              }}
            >
              {sec} ({students.filter((st) => sectionOf(st) === sec).length})
            </button>
          ))}
        </div>

        <div className="dtr-legend">
          <span>
            <i className="swatch swatch-full" />
            Passed
          </span>
          <span>
            <i className="swatch swatch-low" />
            Not passed (click to mark as passed)
          </span>
        </div>

        <div className="dtr-grid-wrap">
          <table className="dtr-grid">
            <thead>
              <tr>
                <th className="col-n">#</th>
                <th className="col-name">Student Name</th>
                <th>Student No.</th>
                <th>Passed</th>
                {Array.from({ length: weekCount }, (_, i) => (
                  <th key={i}>Week {i + 1}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={weekCount + 4}>No students match your search.</td>
                </tr>
              )}
              {rows.map((st, idx) => {
                const passed = passedBy(st.id);
                return (
                  <tr key={st.id} className={st.id === focusId ? "row-focus" : undefined}>
                    <td className="col-n">{idx + 1}</td>
                    <td className="col-name">{st.name}</td>
                    <td>{st.studentNo}</td>
                    <td>
                      {passed} / {weekCount}
                    </td>
                    {Array.from({ length: weekCount }, (_, i) => {
                      const week = i + 1;
                      const r = reportOf(st.id, week);
                      if (!r) {
                        return (
                          <td
                            key={i}
                            className="dtr-cell cell-low"
                            tabIndex={0}
                            title="Click to mark as passed"
                            onClick={() => markPassed(st, week)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                markPassed(st, week);
                              }
                            }}
                          >
                            <span className="report-missing">Not passed</span>
                          </td>
                        );
                      }
                      const when = r.submittedOn || r.weekEnd;
                      return (
                        <td
                          key={i}
                          className="dtr-cell cell-full"
                          tabIndex={0}
                          title="Click for details"
                          onClick={() => openDetails(st, week)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              openDetails(st, week);
                            }
                          }}
                        >
                          <div className="dtr-week-cell">
                            <strong>&#10003; Passed</strong>
                            {when && <small>{formatDate(when)}</small>}
                            <div className="cell-actions">
                              <button
                                className="cell-detail"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDetails(st, week);
                                }}
                              >
                                Details
                              </button>
                              <button
                                className="cell-detail danger"
                                title="Mark as not passed"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  askClear(r);
                                }}
                              >
                                Clear
                              </button>
                            </div>
                          </div>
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
                  <td className="col-name">Passed ({rows.length} students)</td>
                  <td></td>
                  <td></td>
                  {Array.from({ length: weekCount }, (_, i) => (
                    <td key={i}>
                      {rows.filter((st) => reportOf(st.id, i + 1)).length} / {rows.length}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {clearTarget && (
        <ConfirmDialog
          danger
          title="Mark as not passed?"
          message={
            <>
              Week {clearTarget.weekNo}
              {clearStudent && (
                <>
                  {" "}
                  for <strong>{clearStudent.name}</strong>
                </>
              )}{" "}
              will be marked as not passed.
              {clearTarget.accomplishments.trim() &&
                " The accomplishments text saved for this week will be deleted too."}{" "}
              This cannot be undone.
            </>
          }
          confirmLabel="Mark as not passed"
          onConfirm={() => doClear(clearTarget)}
          onCancel={() => setClearTarget(null)}
        />
      )}
    </>
  );
}