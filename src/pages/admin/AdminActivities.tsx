import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatDate, load, save } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import {
  ACT_KEY,
  ACTIVITY_REQUIRED_HOURS,
  countedHoursAcrossTerms,
  deleteProof,
  termCount,
  termOf,
} from "../../lib/activities";
import type { SchoolActivity } from "../../lib/activities";
import { useDataVersion } from "../../lib/useDataVersion";
import { useSection } from "../../lib/useSection";
import { useStudentFocus } from "../../lib/useStudentFocus";
import { toast } from "../../lib/toast";
import ConfirmDialog from "../../components/ConfirmDialog";
import EmptyState from "../../components/EmptyState";

const ALL = "All";
const NO_SECTION = "No section";
const round2 = (n: number) => Math.round(n * 100) / 100;

export default function AdminActivities() {
  const version = useDataVersion();
  const [tick, setTick] = useState(0);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{
    id: string;
    title: string;
    date: string;
    hours: string;
  } | null>(null);
  const [del, setDel] = useState<SchoolActivity | null>(null);
  const [error, setError] = useState("");

  const students = load<Student[]>("ojt_students", []);
  const sectionOf = (s: Student) => s.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [section, setSection] = useSection([ALL, ...sections], ALL);

  const studentOf = (id: string) => students.find((s) => s.id === id);

  useStudentFocus((id) => {
    const s = studentOf(id);
    if (!s) return;
    setSection(sectionOf(s));
    setSearch(s.studentNo);
  });

  const rows = useMemo(() => {
    void version;
    void tick;
    const q = search.trim().toLowerCase();
    return load<SchoolActivity[]>(ACT_KEY, [])
      .map((a) => ({ a, s: studentOf(a.studentId) }))
      .filter(({ a, s }) => {
        if (!s) return false;
        if (section !== ALL && sectionOf(s) !== section) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.studentNo.toLowerCase().includes(q) ||
          a.title.toLowerCase().includes(q)
        );
      })
      .sort(
        ({ a: a1 }, { a: a2 }) =>
          a2.activityDate.localeCompare(a1.activityDate) ||
          (a2.submittedOn ?? "").localeCompare(a1.submittedOn ?? "")
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, section, search]);

  const countedByStudent = useMemo(() => {
    void version;
    void tick;
    const all = load<SchoolActivity[]>(ACT_KEY, []);
    const map = new Map<string, number>();
    for (const s of students) {
      map.set(
        s.id,
        countedHoursAcrossTerms(
          all.filter((a) => a.studentId === s.id),
          termCount(s.requiredHours)
        )
      );
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, students.length]);

  const studentsShown = new Set(rows.map(({ s }) => s!.id)).size;
  const hoursShown = rows.reduce((sum, { a }) => sum + (Number(a.hours) || 0), 0);

  function saveList(next: SchoolActivity[]) {
    save(ACT_KEY, next);
    setTick((n) => n + 1);
  }

  function saveEdit() {
    if (!editing) return;
    const cleanTitle = editing.title.trim();
    const hrs = Number(editing.hours);
    if (!cleanTitle) return setError("Please type the title of the activity.");
    if (!editing.date) return setError("Please pick the date of the activity.");
    if (!editing.hours || !Number.isFinite(hrs) || hrs <= 0) {
      return setError("Please enter the hours rendered (more than 0).");
    }
    if (hrs > 24) return setError("Hours for one activity cannot be more than 24.");
    saveList(
      load<SchoolActivity[]>(ACT_KEY, []).map((a) =>
        a.id === editing.id
          ? { ...a, title: cleanTitle, activityDate: editing.date, hours: round2(hrs) }
          : a
      )
    );
    setEditing(null);
    setError("");
    toast("Activity updated.");
  }

  function doDelete() {
    if (!del) return;
    saveList(load<SchoolActivity[]>(ACT_KEY, []).filter((a) => a.id !== del.id));
    deleteProof(del.proofPath);
    setDel(null);
    toast("Activity removed.");
  }

  return (
    <>
      <div className="card">
        <div className="page-head" style={{ marginBottom: 8 }}>
          <h1>School Activities</h1>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Students enter their activities and hours, with proof. Each term needs{" "}
          {ACTIVITY_REQUIRED_HOURS} school-activity hours (capped at {ACTIVITY_REQUIRED_HOURS} per
          term), so a 2-term student needs {ACTIVITY_REQUIRED_HOURS * 2}. These hours are separate
          from DTR hours and do not affect evaluation milestones.
        </p>

        <div className="stats">
          <div className="stat">
            <div className="stat-label">Activities shown</div>
            <div className="stat-value">{rows.length}</div>
            <div className="stat-sub">{studentsShown} student(s) in this view</div>
          </div>
          <div className="stat">
            <div className="stat-label">Hours shown</div>
            <div className="stat-value">
              {round2(hoursShown)}
              <span className="stat-of"> hrs</span>
            </div>
            <div className="stat-sub">total entered (before per-term cap)</div>
          </div>
          <div className="stat">
            <div className="stat-label">Required per term</div>
            <div className="stat-value">
              {ACTIVITY_REQUIRED_HOURS}
              <span className="stat-of"> hrs</span>
            </div>
            <div className="stat-sub">2-term students need {ACTIVITY_REQUIRED_HOURS * 2}</div>
          </div>
        </div>

        <div className="pager section-tabs">
          {[ALL, ...sections].map((sec) => (
            <button key={sec} className={sec === section ? "active" : ""} onClick={() => setSection(sec)}>
              {sec} ({sec === ALL ? students.length : students.filter((s) => sectionOf(s) === sec).length})
            </button>
          ))}
        </div>

        <div className="dtr-filters">
          <input
            className="input dtr-search"
            type="search"
            placeholder="Search student or activity..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="muted">
            Showing {rows.length} entr{rows.length === 1 ? "y" : "ies"}
          </span>
        </div>
      </div>

      <div className="card">
        {rows.length === 0 ? (
          <EmptyState
            title="No school activities here"
            hint="Try another section or search. Activities appear here as soon as students add them."
          />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Activity</th>
                  <th>Term</th>
                  <th>Date</th>
                  <th>Hours</th>
                  <th>Proof</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ a, s }) => {
                  const student = s!;
                  return (
                    <tr key={a.id}>
                      <td>
                        <Link to="/admin/dtr" state={{ focusStudent: student.id }}>
                          {student.name}
                        </Link>
                        <div className="muted">
                          {student.studentNo} | {sectionOf(student)}
                        </div>
                        <div className="muted">
                          {round2(countedByStudent.get(student.id) ?? 0)} /{" "}
                          {termCount(student.requiredHours) * ACTIVITY_REQUIRED_HOURS} hrs counted
                        </div>
                      </td>
                      <td>{a.title}</td>
                      <td>Term {termOf(a)}</td>
                      <td>{formatDate(a.activityDate)}</td>
                      <td>{round2(a.hours)}</td>
                      <td>
                        {a.proof ? (
                          <a href={a.proof} target="_blank" rel="noreferrer">
                            {/\.pdf$/i.test(a.proofPath) ? "Open PDF" : "View photo"}
                          </a>
                        ) : (
                          <span className="muted">{a.proofName || "Uploaded"}</span>
                        )}
                      </td>
                      <td>
                        <div className="cell-actions">
                          <button
                            className="cell-detail"
                            type="button"
                            onClick={() => {
                              setError("");
                              setEditing({ id: a.id, title: a.title, date: a.activityDate, hours: String(a.hours) });
                            }}
                          >
                            Edit
                          </button>
                          <button className="cell-detail danger" type="button" onClick={() => setDel(a)}>
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <ConfirmDialog
          title="Edit activity"
          confirmLabel="Save changes"
          onConfirm={saveEdit}
          onCancel={() => {
            setEditing(null);
            setError("");
          }}
        >
          <label className="block-label">
            Title of activity
            <input
              className="input"
              type="text"
              maxLength={200}
              autoFocus
              value={editing.title}
              onChange={(e) => setEditing({ ...editing, title: e.target.value })}
            />
          </label>
          <label className="block-label">
            Date of activity
            <input
              className="input"
              type="date"
              value={editing.date}
              onChange={(e) => setEditing({ ...editing, date: e.target.value })}
            />
          </label>
          <label className="block-label">
            Hours rendered
            <input
              className="input"
              type="number"
              min="0"
              step="any"
              value={editing.hours}
              onChange={(e) => setEditing({ ...editing, hours: e.target.value })}
            />
          </label>
          {error && <p className="error">{error}</p>}
        </ConfirmDialog>
      )}

      {del && (
        <ConfirmDialog
          danger
          title="Remove this activity?"
          message={
            <>
              Remove <strong>{del.title}</strong> by{" "}
              <strong>{studentOf(del.studentId)?.name ?? "this student"}</strong>? The uploaded proof
              will be deleted too. This cannot be undone.
            </>
          }
          confirmLabel="Remove activity"
          onConfirm={doDelete}
          onCancel={() => setDel(null)}
        />
      )}
    </>
  );
}
