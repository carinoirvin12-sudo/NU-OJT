import { Link } from "react-router-dom";
import { load, formatDate, formatPeriod } from "../../lib/storage";
import type { Student, DtrRecord } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import { EVAL_KEY, crossingWeek, evalDate } from "../../lib/evaluation";
import type { Evaluation } from "../../lib/evaluation";
import { useDataVersion } from "../../lib/useDataVersion";
import { ACT_KEY, ACTIVITY_REQUIRED_HOURS, countedHours, pendingCount } from "../../lib/activities";
import type { SchoolActivity } from "../../lib/activities";
import EmptyState from "../../components/EmptyState";

const round2 = (n: number) => Math.round(n * 100) / 100;

export default function StudentDTR() {
  useDataVersion(); // redraw with fresh hours after a background refresh
  const studentId = getCurrentAccount()?.studentId;
  const student = load<Student[]>("ojt_students", []).find((s) => s.id === studentId);
  const records = load<DtrRecord[]>("ojt_dtr_records", [])
    .filter((r) => r.studentId === studentId)
    .sort((a, b) => (a.weekNo ?? 0) - (b.weekNo ?? 0) || a.periodStart.localeCompare(b.periodStart));
  const total = records.reduce((sum, r) => sum + r.totalHours, 0);

  // School activities are tracked separately: they never add to the DTR total.
  const myActivities = load<SchoolActivity[]>(ACT_KEY, []).filter(
    (a) => a.studentId === studentId
  );
  const activityHours = countedHours(myActivities);
  const activityPending = pendingCount(myActivities);
  const activityPct = Math.min(100, (activityHours / ACTIVITY_REQUIRED_HOURS) * 100);
  const activityDone = activityHours >= ACTIVITY_REQUIRED_HOURS;

  const required = student?.requiredHours ?? 0;
  const remaining = Math.max(required - total, 0);
  const pct = required > 0 ? Math.min(100, (total / required) * 100) : 0;
  const done = required > 0 && total >= required;
  const info = [student?.name, student?.studentNo, student?.section, student?.company]
    .filter(Boolean)
    .join(" | ");

  // Evaluations already done for this student, placed in the week they happened.
  const myEvals = load<Evaluation[]>(EVAL_KEY, [])
    .filter((e) => e.studentId === studentId)
    .sort((a, b) => a.milestone - b.milestone);
  const evalWeekOf = (e: Evaluation) => e.weekNo ?? crossingWeek(records, e.milestone);
  const evalByWeek = new Map<number, Evaluation[]>();
  for (const e of myEvals) {
    const w = evalWeekOf(e);
    if (w === undefined) continue;
    evalByWeek.set(w, [...(evalByWeek.get(w) ?? []), e]);
  }

  const rows = records.map((r, i) => {
    const running = records.slice(0, i + 1).reduce((sum, x) => sum + x.totalHours, 0);
    const week = r.weekNo ?? i + 1;
    const period = r.periodStart ? formatPeriod(r.periodStart, r.periodEnd) : `Week ${week}`;
    const recorded = r.dateRecorded
      ? `${r.periodStart ? "Recorded" : "Report"} ${formatDate(r.dateRecorded)}`
      : "";
    const evaluated = evalByWeek.get(week) ?? [];
    return { r, week, period, recorded, cumulative: round2(running), evaluated };
  });

  const evalText = (list: Evaluation[]) =>
    `Evaluated (${list.map((e) => `${e.milestone} hrs`).join(", ")})`;

  return (
    <div className="card">
      <h1>Daily Time Record</h1>
      {info && <p className="student-info">{info}</p>}

      <div className={done ? "hero hero-done" : "hero"}>
        {required > 0 ? (
          <>
            <div className="hero-label">{done ? "Status" : "Hours remaining"}</div>
            <div className="hero-value">{done ? "Completed" : round2(remaining)}</div>
            <div className="hero-sub">
              {done
                ? `${round2(total)} of ${required} required hrs rendered`
                : `of ${required} required hrs`}
            </div>
            <div className="progress" aria-hidden="true">
              <div className="progress-bar" style={{ width: `${pct}%` }} />
            </div>
            <div className="hero-sub">
              {round2(total)} hrs rendered &middot; {Math.round(pct)}% complete
            </div>
          </>
        ) : (
          <>
            <div className="hero-label">Hours rendered</div>
            <div className="hero-value">{round2(total)}</div>
            <div className="hero-sub">No required hours set yet.</div>
          </>
        )}
      </div>

      <div className="stats">
        <div className="stat">
          <div className="stat-label">OJT hours</div>
          <div className="stat-value">
            {round2(total)}
            {required > 0 && <span className="stat-of"> / {required}</span>}
          </div>
          <div className="progress progress-sm" aria-hidden="true">
            <div
              className={done ? "progress-bar done" : "progress-bar"}
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="stat-sub">{done ? "Requirement completed." : "From your DTR records."}</div>
        </div>
        <div className="stat">
          <div className="stat-label">School activities</div>
          <div className="stat-value">
            {round2(activityHours)}
            <span className="stat-of"> / {ACTIVITY_REQUIRED_HOURS}</span>
          </div>
          <div className="progress progress-sm" aria-hidden="true">
            <div
              className={activityDone ? "progress-bar done" : "progress-bar"}
              style={{ width: `${activityPct}%` }}
            />
          </div>
          <div className="stat-sub">
            {activityDone ? (
              "Requirement completed."
            ) : activityPending > 0 ? (
              `${activityPending} waiting for approval`
            ) : (
              <>
                <Link to="/student/activities">Add an activity</Link>
              </>
            )}
          </div>
        </div>
      </div>
      <p className="muted">
        Total requirement: {required > 0 ? required : 350} OJT + {ACTIVITY_REQUIRED_HOURS} school
        activities. The two are tracked separately and are not added together.
      </p>

      {myEvals.length > 0 && (
        <ul className="eval-summary">
          {myEvals.map((e) => {
            const w = evalWeekOf(e);
            return (
              <li key={e.id}>
                &#10003; Evaluated at {e.milestone} hrs
                {w !== undefined && ` · Week ${w}`}
                {evalDate(e) && ` · ${evalDate(e)}`}
              </li>
            );
          })}
        </ul>
      )}

      {records.length === 0 ? (
        <EmptyState
          title="No records yet"
          hint="Your weekly hours will appear here once your coordinator records them."
        />
      ) : (
        <>
          <h2>Weekly hours</h2>
          <table className="records-table">
            <thead>
              <tr>
                <th>Period</th>
                <th>Total Hours</th>
                <th>Date Recorded</th>
                <th>Hours so far</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ r, period, cumulative, evaluated }) => (
                <tr key={r.id} className={evaluated.length > 0 ? "row-evaluated" : undefined}>
                  <td>
                    {period}
                    {evaluated.length > 0 && (
                      <span className="chip chip-done">&#10003; {evalText(evaluated)}</span>
                    )}
                  </td>
                  <td>{r.totalHours}</td>
                  <td>{r.dateRecorded ? formatDate(r.dateRecorded) : "—"}</td>
                  <td>{cumulative}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="record-cards">
            {rows.map(({ r, week, period, recorded, cumulative, evaluated }) => (
              <li
                className={evaluated.length > 0 ? "record-card record-card-evaluated" : "record-card"}
                key={r.id}
              >
                <div className="record-card-top">
                  <strong>Week {week}</strong>
                  <span className="record-hours">{r.totalHours} hrs</span>
                </div>
                {evaluated.length > 0 && (
                  <div>
                    <span className="chip chip-done">&#10003; {evalText(evaluated)}</span>
                  </div>
                )}
                {r.periodStart && <div className="record-meta">{period}</div>}
                {recorded && <div className="record-meta">{recorded}</div>}
                <div className="record-meta">Hours so far: {cumulative}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}