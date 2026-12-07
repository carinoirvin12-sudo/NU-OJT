import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatDate, load, save } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import {
  ACT_KEY,
  ACTIVITY_REQUIRED_HOURS,
  countedHours,
  deleteProof,
  pendingCount,
} from "../../lib/activities";
import type { ActivityStatus, SchoolActivity } from "../../lib/activities";
import { useDataVersion } from "../../lib/useDataVersion";
import { useSection } from "../../lib/useSection";
import { useStudentFocus } from "../../lib/useStudentFocus";
import { toast } from "../../lib/toast";
import ConfirmDialog from "../../components/ConfirmDialog";
import EmptyState from "../../components/EmptyState";

const ALL = "All";
const NO_SECTION = "No section";
const todayIso = () => new Date().toLocaleDateString("en-CA");
const round2 = (n: number) => Math.round(n * 100) / 100;

const statusChip = (status: ActivityStatus) =>
  status === "Approved"
    ? "chip chip-done"
    : status === "Rejected"
      ? "chip chip-bad"
      : "chip chip-progress";

const STATUS_ORDER: Record<ActivityStatus, number> = {
  Pending: 0,
  Rejected: 1,
  Approved: 2,
};

export default function AdminActivities() {
  const version = useDataVersion();
  const [tick, setTick] = useState(0);
  const [status, setStatus] = useState<"All" | ActivityStatus>("All");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ id: string; title: string; date: string } | null>(null);
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null);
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
    setStatus("All");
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
        if (status !== "All" && a.status !== status) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.studentNo.toLowerCase().includes(q) ||
          a.title.toLowerCase().includes(q)
        );
      })
      .sort(
        ({ a: a1 }, { a: a2 }) =>
          STATUS_ORDER[a1.status] - STATUS_ORDER[a2.status] ||
          a2.activityDate.localeCompare(a1.activityDate) ||
          (a2.submittedOn ?? "").localeCompare(a1.submittedOn ?? "")
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, section, status, search]);

  // Approved activity hours per student, capped at 50 and based on ALL their entries
  // (not just the rows currently filtered on screen).
  const countedByStudent = useMemo(() => {
    void version;
    void tick;
    const all = load<SchoolActivity[]>(ACT_KEY, []);
    const map = new Map<string, number>();
    for (const s of students) {
      map.set(
        s.id,
        countedHours(all.filter((a) => a.studentId === s.id))
      );
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, students.length]);

  const pending = pendingCount(rows.map((r) => r.a));
  const approvedTotal = rows.reduce((sum, { a }) => sum + (a.status === "Approved" ? a.hours : 0), 0);
  const studentsShown = new Set(rows.map(({ s }) => s!.id)).size;

  function saveList(next: SchoolActivity[]) {
    save(ACT_KEY, next);
    setTick((n) => n + 1);
  }

  function setStatusOf(a: SchoolActivity, next: ActivityStatus, reason = "") {
    saveList(
      load<SchoolActivity[]>(ACT_KEY, []).map((x) =>
        x.id === a.id
          ? {
              ...x,
              status: next,
              reviewedOn: next === "Pending" ? undefined : todayIso(),
              rejectionReason: reason,
            }
          : x
      )
    );
    toast(
      next === "Approved"
        ? `${a.hours} hrs approved.`
        : next === "Rejected"
          ? "Activity rejected."
          : "Activity moved back to Pending."
    );
  }

  function saveEdit() {
    if (!editing) return;
    const cleanTitle = editing.title.trim();
    if (!cleanTitle) return setError("Please type the title of the activity.");
    if (!editing.date) return setError("Please pick the date of the activity.");
    saveList(
      load<SchoolActivity[]>(ACT_KEY, []).map((a) =>
        a.id === editing.id
          ? { ...a, title: cleanTitle, activityDate: editing.date }
          : a
      )
    );
    setEditing(null);
    setError("");
    toast("Activity updated.");
  }

  function doReject() {
    if (!rejecting) return;
    const a = load<SchoolActivity[]>(ACT_KEY, []).find((x) => x.id === rejecting.id);
    if (a) setStatusOf(a, "Rejected", rejecting.reason.trim() || "No reason given.");
    setRejecting(null);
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
          Students upload one entry per attendance (8 hrs each) with a proof. Approve an entry to
          count its hours toward the fixed {ACTIVITY_REQUIRED_HOURS}-hour requirement. These hours
          are separate from DTR hours and do not affect evaluation milestones.
        </p>

        <div className="stats">
          <div className="stat">
            <div className="stat-label">Pending</div>
            <div className="stat-value">{pending}</div>
            <div className="stat-sub">waiting for your review</div>
          </div>
          <div className="stat">
            <div className="stat-label">Approved hours shown</div>
            <div className="stat-value">
              {round2(approvedTotal)}
              <span className="stat-of"> hrs</span>
            </div>
            <div className="stat-sub">{studentsShown} student(s) in this view</div>
          </div>
          <div className="stat">
            <div className="stat-label">Required per student</div>
            <div className="stat-value">
              {ACTIVITY_REQUIRED_HOURS}
              <span className="stat-of"> hrs</span>
            </div>
            <div className="stat-sub">fixed for everyone</div>
          </div>
        </div>

        <div className="pager section-tabs">
          {[ALL, ...sections].map((sec) => (
            <button
              key={sec}
              className={sec === section ? "active" : ""}
              onClick={() => setSection(sec)}
            >
              {sec} (
              {sec === ALL
                ? students.length
                : students.filter((s) => sectionOf(s) === sec).length}
              )
            </button>
          ))}
        </div>

        <div className="dtr-filters">
          <label>
            Status
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as "All" | ActivityStatus)}
            >
              <option value="All">All</option>
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </label>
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
            hint="Try another section or status. Students' uploads appear here as soon as they submit them."
          />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Activity</th>
                  <th>Date</th>
                  <th>Hours</th>
                  <th>Proof</th>
                  <th>Status</th>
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
                          {round2(countedByStudent.get(student.id) ?? 0)} / {ACTIVITY_REQUIRED_HOURS}{" "}
                          hrs approved
                        </div>
                      </td>
                      <td>
                        {a.title}
                        {a.status === "Rejected" && a.rejectionReason && (
                          <div className="muted">Reason: {a.rejectionReason}</div>
                        )}
                      </td>
                      <td>{formatDate(a.activityDate)}</td>
                      <td>{a.hours}</td>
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
                        <span className={statusChip(a.status)}>{a.status}</span>
                        {a.reviewedOn && (
                          <div className="muted">{formatDate(a.reviewedOn)}</div>
                        )}
                      </td>
                      <td>
                        <div className="cell-actions">
                          {a.status !== "Approved" && (
                            <button
                              className="cell-detail"
                              type="button"
                              onClick={() => setStatusOf(a, "Approved")}
                            >
                              Approve
                            </button>
                          )}
                          {a.status !== "Rejected" && (
                            <button
                              className="cell-detail danger"
                              type="button"
                              onClick={() => setRejecting({ id: a.id, reason: "" })}
                            >
                              Reject
                            </button>
                          )}
                          {a.status !== "Pending" && (
                            <button
                              className="cell-detail"
                              type="button"
                              title="Move back to Pending so the student can edit it"
                              onClick={() => setStatusOf(a, "Pending")}
                            >
                              Set pending
                            </button>
                          )}
                          <button
                            className="cell-detail"
                            type="button"
                            onClick={() => {
                              setError("");
                              setEditing({
                                id: a.id,
                                title: a.title,
                                date: a.activityDate,
                              });
                            }}
                          >
                            Edit
                          </button>
                          <button
                            className="cell-detail danger"
                            type="button"
                            onClick={() => setDel(a)}
                          >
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
          {error && <p className="error">{error}</p>}
        </ConfirmDialog>
      )}

      {rejecting && (
        <ConfirmDialog
          danger
          title="Reject this activity?"
          message="The student will see the reason and can submit it again."
          confirmLabel="Reject activity"
          confirmDisabled={!rejecting.reason.trim()}
          onConfirm={doReject}
          onCancel={() => setRejecting(null)}
        >
          <label className="block-label">
            Reason (shown to the student)
            <textarea
              className="input"
              rows={3}
              autoFocus
              value={rejecting.reason}
              onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })}
              placeholder="e.g. Proof does not match the attendance sheet"
            />
          </label>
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
