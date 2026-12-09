import { Link } from "react-router-dom";
import { load, formatDate, formatPeriod } from "../../lib/storage";
import type { Student, DtrRecord } from "../../lib/storage";
import { attentionOf, STALE_DAYS } from "../../lib/status";
import { useSection } from "../../lib/useSection";
import { useDataVersion } from "../../lib/useDataVersion";
import { EVAL_KEY, evalInfo, evalLabel } from "../../lib/evaluation";
import type { Evaluation } from "../../lib/evaluation";
import {
  ACT_KEY,
  activityRequirement,
  countedHoursAcrossTerms,
  termCount,
} from "../../lib/activities";
import type { SchoolActivity } from "../../lib/activities";
import EmptyState from "../../components/EmptyState";
import "./AdminDashboard.css";

const ALL = "All";
const NO_SECTION = "No section";

const round2 = (n: number) => Math.round(n * 100) / 100;

export default function AdminDashboard() {
  useDataVersion(); // redraw with fresh numbers after a background refresh
  const students = load<Student[]>("ojt_students", []);
  const records = load<DtrRecord[]>("ojt_dtr_records", []);
  const evaluations = load<Evaluation[]>(EVAL_KEY, []);
  const activities = load<SchoolActivity[]>(ACT_KEY, []);

  const sectionOf = (s: Student) => s.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [view, setPick] = useSection([ALL, ...sections], ALL);

  // Same order as the Excel (by row), then by name for students added by hand.
  const scoped = students
    .filter((s) => view === ALL || sectionOf(s) === view)
    .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name));

  const buildRows = (list: Student[]) =>
    list.map((s) => {
      const mine = records.filter((r) => r.studentId === s.id);
      const total = mine.reduce((sum, r) => sum + r.totalHours, 0);
      const pct = s.requiredHours > 0 ? Math.min(100, (total / s.requiredHours) * 100) : 0;
      const done = s.requiredHours > 0 && total >= s.requiredHours;
      const actRequired = activityRequirement(s.requiredHours);
      const act = countedHoursAcrossTerms(
        activities.filter((a) => a.studentId === s.id),
        termCount(s.requiredHours)
      );
      return { s, total, pct, done, act, actRequired, attention: attentionOf(mine) };
    });
  const rows = buildRows(scoped);

  const totalHours = rows.reduce((sum, r) => sum + r.total, 0);
  const totalActivities = rows.reduce((sum, r) => sum + r.act, 0);
  const totalRequired = scoped.reduce((sum, s) => sum + s.requiredHours, 0);
  const completed = rows.filter((r) => r.done).length;
  const overall = totalRequired > 0 ? Math.min(100, (totalHours / totalRequired) * 100) : 0;

  const lowest = rows
    .filter((r) => !r.done && r.s.requiredHours > 0)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 5);

  // Students whose hours reached the next evaluation milestone (150, 350 hrs) and are not evaluated yet.
  const ready = rows
    .flatMap(({ s, total }) => {
      const info = evalInfo(total, evaluations.filter((e) => e.studentId === s.id));
      return info.kind === "ready" ? [{ s, total, milestone: info.milestone }] : [];
    })
    .sort(
      (a, b) =>
        sectionOf(a.s).localeCompare(sectionOf(b.s)) || (a.s.order ?? 1e9) - (b.s.order ?? 1e9)
    );

  const noRecord = rows.filter((r) => r.attention.kind === "none");
  const stale = rows.filter((r) => r.attention.kind === "stale");
  const attentionCount = noRecord.length + stale.length;

  const studentOf = (id: string) => students.find((s) => s.id === id);
  const nameOf = (id: string) => studentOf(id)?.name ?? "Unknown";
  // Every student name (and "Open DTR") jumps straight to that row in the DTR grid.
  const dtrLink = (id: string) => ({ to: "/admin/dtr", state: { focusStudent: id } });
  const ids = new Set(scoped.map((s) => s.id));
  const scopedRecords = records.filter((r) => ids.has(r.studentId));
  const recent = [...scopedRecords]
    .sort((a, b) => b.dateRecorded.localeCompare(a.dateRecorded))
    .slice(0, 5);

  if (students.length === 0) {
    return (
      <div className="card">
        <h1>Dashboard</h1>
        <EmptyState title="No students yet" hint="Add a student to start tracking hours.">
          <p>
            <Link to="/admin/students">Add a student</Link>
          </p>
        </EmptyState>
      </div>
    );
  }

  return (
    <>
      <div className="pager section-tabs dash-tabs">
        {[ALL, ...sections].map((sec) => (
          <button key={sec} className={sec === view ? "active" : ""} onClick={() => setPick(sec)}>
            {sec} ({sec === ALL ? students.length : students.filter((s) => sectionOf(s) === sec).length})
          </button>
        ))}
      </div>

      <div className="card">
        <h1>Dashboard</h1>

        <div className="stats">
          <div className="stat">
            <div className="stat-label">Students</div>
            <div className="stat-value">{scoped.length}</div>
          </div>
          <div className={ready.length > 0 ? "stat stat-eval" : "stat"}>
            <div className="stat-label">Ready for evaluation</div>
            <div className="stat-value">{ready.length}</div>
          </div>
          <div className="stat stat-ok">
            <div className="stat-label">Completed</div>
            <div className="stat-value">
              {completed}
              <span className="stat-of"> / {scoped.length}</span>
            </div>
          </div>
          <div className={attentionCount > 0 ? "stat stat-warn" : "stat stat-ok"}>
            <div className="stat-label">Needs attention</div>
            <div className="stat-value">{attentionCount}</div>
          </div>
          <div className="stat">
            <div className="stat-label">School activities</div>
            <div className="stat-value">
              {round2(totalActivities)}
              <span className="stat-of">
                {" "}
                / {rows.reduce((sum, r) => sum + r.actRequired, 0)}
              </span>
            </div>
            <div className="stat-sub">hrs counted</div>
          </div>
        </div>

        {totalRequired > 0 && (
          <>
            <div className="overall-head">
              <span>Overall progress</span>
              <strong>{Math.round(overall)}%</strong>
            </div>
            <div className="progress" aria-hidden="true">
              <div className="progress-bar" style={{ width: `${overall}%` }} />
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h2>Ready for evaluation</h2>
        {ready.length === 0 ? (
          <p className="muted">No one is waiting for an evaluation right now.</p>
        ) : (
          <>
            <p className="muted">
              These students reached the hours for their next evaluation. Mark it in the DTR page once
              it is done.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  {view === ALL && <th>Section</th>}
                  <th>Hours</th>
                  <th>Evaluation</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {ready.map(({ s, total, milestone }) => (
                  <tr key={s.id}>
                    <td>
                      {s.name} <span className="muted">({s.studentNo})</span>
                    </td>
                    {view === ALL && <td>{sectionOf(s)}</td>}
                    <td>{round2(total)} hrs</td>
                    <td>
                      <span className="chip chip-progress">
                        {evalLabel(milestone)} ({milestone} hrs)
                      </span>
                    </td>
                    <td>
                      <Link {...dtrLink(s.id)}>Open DTR</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      <div className="card">
        <h2>Needs attention</h2>
        {attentionCount === 0 ? (
          <p className="muted">Everyone has a recent record.</p>
        ) : (
          <>
            <p className="attention-summary">
              <span className="tag-warn">{noRecord.length}</span> with no hours recorded yet
              <span className="attention-sep">·</span>
              <span className="tag-warn">{stale.length}</span> with no record in the last {STALE_DAYS}{" "}
              days
            </p>
            {noRecord.length > 0 && (
              <details className="import-summary">
                <summary>No hours recorded yet ({noRecord.length})</summary>
                <ul>
                  {noRecord.map(({ s }) => (
                    <li key={s.id}>
                      <Link {...dtrLink(s.id)}>{s.name}</Link>{" "}
                      <span className="muted">({sectionOf(s)})</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {stale.length > 0 && (
              <details className="import-summary">
                <summary>
                  No record in the last {STALE_DAYS} days ({stale.length})
                </summary>
                <ul>
                  {stale.map(({ s, attention }) => (
                    <li key={s.id}>
                      <Link {...dtrLink(s.id)}>{s.name}</Link>{" "}
                      <span className="muted">({sectionOf(s)})</span>
                      {attention.kind === "stale" && (
                        <span className="muted"> - last record {attention.days} days ago</span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>

      <div className="card">
        <h2>Lowest progress</h2>
        {lowest.length === 0 ? (
          <p className="muted">Everyone has reached their required hours.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Hours</th>
                <th>School Activities</th>
                <th>Progress</th>
              </tr>
            </thead>
            <tbody>
              {lowest.map(({ s, total, pct, act, actRequired }) => (
                <tr key={s.id}>
                  <td>
                    <Link {...dtrLink(s.id)}>{s.name}</Link>{" "}
                    <span className="muted">({s.studentNo})</span>
                  </td>
                  <td>
                    {round2(total)} / {s.requiredHours} hrs
                  </td>
                  <td>
                    {round2(act)} / {actRequired} hrs
                  </td>
                  <td className="cell-progress">
                    <div className="progress progress-sm" aria-hidden="true">
                      <div className="progress-bar" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="stat-sub">{Math.round(pct)}%</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Recently recorded</h2>
        {recent.length === 0 ? (
          <EmptyState title="No DTR records yet">
            <p>
              <Link to="/admin/dtr">Add one</Link>
            </p>
          </EmptyState>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Period</th>
                <th>Hours</th>
                <th>Recorded</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((r) => (
                <tr key={r.id}>
                  <td>
                    {studentOf(r.studentId) ? (
                      <Link {...dtrLink(r.studentId)}>{nameOf(r.studentId)}</Link>
                    ) : (
                      nameOf(r.studentId)
                    )}
                  </td>
                  <td>
                    {r.periodStart
                      ? formatPeriod(r.periodStart, r.periodEnd)
                      : r.weekNo
                        ? `Week ${r.weekNo}`
                        : "—"}
                  </td>
                  <td>{r.totalHours}</td>
                  <td>{formatDate(r.dateRecorded)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}