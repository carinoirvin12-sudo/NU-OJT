import { Link } from "react-router-dom";
import { load, formatDate } from "../../lib/storage";
import type { Student, DtrRecord, WeeklyReport } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import { EVAL_KEY, evalInfo, evalLabel, evalDate } from "../../lib/evaluation";
import type { Evaluation } from "../../lib/evaluation";
import { APP_KEY } from "../../lib/application";
import type { Application } from "../../lib/application";
import { loadMou, mouOf, mouChip } from "../../lib/mou";
import { ACT_KEY, ACTIVITY_REQUIRED_HOURS, countedHours, pendingCount } from "../../lib/activities";
import type { SchoolActivity } from "../../lib/activities";
import { useDataVersion } from "../../lib/useDataVersion";
import EmptyState from "../../components/EmptyState";
import "./StudentHome.css";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "DELA CRUZ, JUAN MIGUEL" -> "Juan". Falls back to the first word. */
function firstName(full?: string) {
  if (!full) return "";
  const part = full.includes(",") ? full.split(",")[1] : full;
  const word = part.trim().split(/\s+/)[0] ?? "";
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export default function StudentHome() {
  useDataVersion(); // redraw with fresh hours after a background refresh
  const studentId = getCurrentAccount()?.studentId;
  const student = load<Student[]>("ojt_students", []).find((s) => s.id === studentId);

  if (!student) {
    return (
      <div className="card">
        <h1>Home</h1>
        <EmptyState
          title="Your account is not linked to a student record"
          hint="Please ask your admin to check your account."
        />
      </div>
    );
  }

  // Hours
  const records = load<DtrRecord[]>("ojt_dtr_records", [])
    .filter((r) => r.studentId === studentId)
    .sort((a, b) => (a.weekNo ?? 0) - (b.weekNo ?? 0) || a.periodStart.localeCompare(b.periodStart));
  const total = records.reduce((sum, r) => sum + r.totalHours, 0);
  const required = student.requiredHours;
  const remaining = Math.max(required - total, 0);
  const pct = required > 0 ? Math.min(100, (total / required) * 100) : 0;
  const done = required > 0 && total >= required;
  const last = records[records.length - 1];

  // Evaluation
  const myEvals = load<Evaluation[]>(EVAL_KEY, []).filter((e) => e.studentId === studentId);
  const info = evalInfo(total, myEvals);

  // Weekly reports (same week count as the Weekly Reports page)
  const allReports = load<WeeklyReport[]>("ojt_reports", []);
  const passed = allReports.filter((r) => r.studentId === studentId).length;
  const dtrAll = load<DtrRecord[]>("ojt_dtr_records", []);
  const dataMax = Math.max(0, ...allReports.map((r) => r.weekNo), ...dtrAll.map((r) => r.weekNo ?? 0));
  const weekCount = Math.max(1, dataMax, load<number>("ojt_report_weeks", 0));

  // Application form: "filled up" = saved and has the 2x2 photo
  const app = load<Application[]>(APP_KEY, []).find((a) => a.studentId === studentId && a.updatedAt);
  const appChip = !app
    ? { cls: "chip chip-bad", text: "Not filled up yet" }
    : !app.photo
      ? { cls: "chip chip-bad", text: "2x2 photo needed" }
      : { cls: "chip chip-done", text: "Filled up" };

  // MOU
  const mou = mouOf(loadMou(), studentId);

  // School activities (separate from DTR hours)
  const myActivities = load<SchoolActivity[]>(ACT_KEY, []).filter(
    (a) => a.studentId === studentId
  );
  const actHours = countedHours(myActivities);
  const actPending = pendingCount(myActivities);

  const name = firstName(student.name);
  const meta = [student.studentNo, student.section, student.company].filter(Boolean).join(" | ");

  return (
    <div className="card">
      <h1 className="home-greeting">{name ? `Hi, ${name}` : "Welcome"}</h1>
      {meta && <p className="student-info">{meta}</p>}

      <div className={done ? "hero hero-done" : "hero"}>
        <div className="hero-label">Hours rendered</div>
        <div className="hero-value">
          {round2(total)}
          {required > 0 && <span className="stat-of"> / {required}</span>}
        </div>
        <div className="hero-sub">
          {required <= 0
            ? "No required hours set yet."
            : done
              ? "Required hours completed."
              : `${round2(remaining)} hrs remaining`}
        </div>
        {required > 0 && (
          <div className="progress" aria-hidden="true">
            <div className="progress-bar" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      <div className="home-grid">
        <Link to="/student/dtr" className="home-card home-card-wide">
          <span className="home-card-label">Evaluation</span>
          {info.kind === "ready" && (
            <>
              <span className="chip chip-progress">Ready for evaluation</span>
              <span className="home-card-sub">
                You reached {info.milestone} hrs. Your {evalLabel(info.milestone)} is ready.
              </span>
            </>
          )}
          {info.kind === "waiting" && (
            <>
              <span className="home-card-value">{round2(info.remaining)} hrs to go</span>
              <span className="home-card-sub">
                Next: {evalLabel(info.milestone)} at {info.milestone} hrs
              </span>
            </>
          )}
          {info.kind === "complete" && <span className="chip chip-done">All evaluations done</span>}
          {info.done.length > 0 && (
            <ul className="home-evals">
              {info.done.map((e) => (
                <li key={e.id}>
                  {evalLabel(e.milestone)} done{evalDate(e) ? ` on ${evalDate(e)}` : ""}
                </li>
              ))}
            </ul>
          )}
        </Link>

        <Link to="/student/report" className="home-card">
          <span className="home-card-label">Weekly reports</span>
          <span className="home-card-value">
            {passed} / {weekCount}
          </span>
          <span className="home-card-sub">weeks passed</span>
        </Link>

        <Link to="/student/activities" className="home-card">
          <span className="home-card-label">School activities</span>
          <span className="home-card-value">
            {round2(actHours)} / {ACTIVITY_REQUIRED_HOURS}
          </span>
          <span className="home-card-sub">
            {actPending > 0 ? `${actPending} waiting for approval` : "hrs approved"}
          </span>
        </Link>

        <Link to="/student/dtr" className="home-card">
          <span className="home-card-label">Latest record</span>
          {last ? (
            <>
              <span className="home-card-value">
                Week {last.weekNo ?? records.length} | {round2(last.totalHours)} hrs
              </span>
              <span className="home-card-sub">
                {last.dateRecorded ? formatDate(last.dateRecorded) : "No date"}
              </span>
            </>
          ) : (
            <span className="home-card-sub">No hours recorded yet.</span>
          )}
        </Link>

        <Link to="/student/application" className="home-card">
          <span className="home-card-label">Application form</span>
          <span className={appChip.cls}>{appChip.text}</span>
          <span className="home-link">Open form</span>
        </Link>

        <Link to="/student/mou" className="home-card">
          <span className="home-card-label">MOU</span>
          <span className={mouChip(mou.status)}>{mou.status}</span>
          <span className="home-link">View status</span>
        </Link>
      </div>
    </div>
  );
}