import { load, formatDate } from "../../lib/storage";
import type { Student, WeeklyReport, DtrRecord } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import { useDataVersion } from "../../lib/useDataVersion";

export default function StudentReport() {
  useDataVersion(); // redraw with fresh reports after a background refresh
  const studentId = getCurrentAccount()?.studentId;
  const student = load<Student[]>("ojt_students", []).find((s) => s.id === studentId);
  const allReports = load<WeeklyReport[]>("ojt_reports", []);
  const mine = allReports.filter((r) => r.studentId === studentId);

  // Same number of weeks the admin sees in the Weekly Reports grid.
  const dtr = load<DtrRecord[]>("ojt_dtr_records", []);
  const dataMax = Math.max(0, ...allReports.map((r) => r.weekNo), ...dtr.map((r) => r.weekNo ?? 0));
  const weekCount = Math.max(1, dataMax, load<number>("ojt_report_weeks", 0));

  const rows = Array.from({ length: weekCount }, (_, i) => {
    const week = i + 1;
    const r = mine.find((x) => x.weekNo === week);
    return {
      week,
      passed: Boolean(r),
      when: r ? r.submittedOn || r.weekEnd : "",
      notes: r?.accomplishments ?? "",
    };
  });
  const passed = rows.filter((r) => r.passed).length;
  const pct = (passed / weekCount) * 100;
  const hasNotes = rows.some((r) => r.notes);
  const info = [student?.name, student?.studentNo, student?.section].filter(Boolean).join(" | ");

  return (
    <div className="card">
      <h1>Weekly Reports</h1>
      {info && <p className="student-info">{info}</p>}

      <div className="hero">
        <div className="hero-label">Weekly reports passed</div>
        <div className="hero-value">
          {passed} / {weekCount}
        </div>
        <div className="hero-sub">weeks</div>
        <div className="progress" aria-hidden="true">
          <div className="progress-bar" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <table className="records-table">
        <thead>
          <tr>
            <th>Week</th>
            <th>Status</th>
            <th>Date passed</th>
            {hasNotes && <th>Accomplishments</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.week}>
              <td>Week {r.week}</td>
              <td>
                <span className={r.passed ? "chip chip-done" : "chip chip-bad"}>
                  {r.passed ? "Passed" : "Not passed"}
                </span>
              </td>
              <td>{r.when ? formatDate(r.when) : "—"}</td>
              {hasNotes && <td className="pre">{r.notes || "—"}</td>}
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="record-cards">
        {rows.map((r) => (
          <li className="record-card" key={r.week}>
            <div className="record-card-top">
              <strong>Week {r.week}</strong>
              <span className={r.passed ? "chip chip-done" : "chip chip-bad"}>
                {r.passed ? "Passed" : "Not passed"}
              </span>
            </div>
            {r.when && <div className="record-meta">Passed on {formatDate(r.when)}</div>}
            {r.notes && <div className="record-meta pre">{r.notes}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}