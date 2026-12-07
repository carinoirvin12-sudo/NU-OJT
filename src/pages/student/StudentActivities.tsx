import { useMemo, useRef, useState } from "react";
import { formatDate, load, save } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import {
  ACT_KEY,
  ACTIVITY_REQUIRED_HOURS,
  HOURS_PER_ATTENDANCE,
  countedHours,
  deleteProof,
  pendingCount,
  prepareProof,
  uploadProof,
} from "../../lib/activities";
import type { SchoolActivity } from "../../lib/activities";
import { useDataVersion } from "../../lib/useDataVersion";
import { useDirty } from "../../lib/useDirty";
import { toast } from "../../lib/toast";
import ConfirmDialog from "../../components/ConfirmDialog";
import EmptyState from "../../components/EmptyState";

const todayIso = () => new Date().toLocaleDateString("en-CA");
const round2 = (n: number) => Math.round(n * 100) / 100;

const statusChip = (status: SchoolActivity["status"]) =>
  status === "Approved"
    ? "chip chip-done"
    : status === "Rejected"
      ? "chip chip-bad"
      : "chip chip-progress";

const newId = () =>
  crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export default function StudentActivities() {
  const version = useDataVersion();
  const [tick, setTick] = useState(0);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<{
    id: string;
    title: string;
    date: string;
    proofPath: string;
    file: File | null;
  } | null>(null);
  const [del, setDel] = useState<SchoolActivity | null>(null);

  const studentId = getCurrentAccount()?.studentId ?? "";
  const student = load<Student[]>("ojt_students", []).find((s) => s.id === studentId);

  const mine = useMemo(() => {
    void version;
    void tick;
    return load<SchoolActivity[]>(ACT_KEY, [])
      .filter((a) => a.studentId === studentId)
      .sort(
        (a, b) =>
          b.activityDate.localeCompare(a.activityDate) ||
          (b.submittedOn ?? "").localeCompare(a.submittedOn ?? "")
      );
  }, [studentId, version, tick]);

  const approved = countedHours(mine);
  const pending = pendingCount(mine);
  const pct = Math.min(100, (approved / ACTIVITY_REQUIRED_HOURS) * 100);
  const done = approved >= ACTIVITY_REQUIRED_HOURS;

  const dirty = !!(title.trim() || date || file || editing);
  useDirty("student-activities-form", dirty);

  function saveList(next: SchoolActivity[]) {
    save(ACT_KEY, next);
    setTick((n) => n + 1);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const cleanTitle = title.trim();
    if (!cleanTitle) return setError("Please type the title of the activity.");
    if (!date) return setError("Please pick the date of the activity.");
    if (date > todayIso()) return setError("The date cannot be in the future.");
    if (!file) return setError("Please attach a proof (photo or PDF).");
    if (!studentId) return setError("Your account is not linked to a student record.");

    setBusy(true);
    try {
      const prepared = await prepareProof(file);
      const uploaded = await uploadProof(studentId, prepared);
      const item: SchoolActivity = {
        id: newId(),
        studentId,
        title: cleanTitle,
        activityDate: date,
        hours: HOURS_PER_ATTENDANCE,
        proofPath: uploaded.path,
        proofName: prepared.name,
        proof: uploaded.url,
        status: "Pending",
        submittedOn: todayIso(),
      };
      saveList([...load<SchoolActivity[]>(ACT_KEY, []), item]);
      setTitle("");
      setDate("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      toast("Activity submitted. It will count once an admin approves it.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not submit the activity.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (!editing || busy) return;
    const cleanTitle = editing.title.trim();
    if (!cleanTitle) return setError("Please type the title of the activity.");
    if (!editing.date) return setError("Please pick the date of the activity.");
    if (editing.date > todayIso()) return setError("The date cannot be in the future.");

    setBusy(true);
    try {
      // A rejected entry can be fixed here: an optional new proof replaces the old one,
      // and saving always sends it back to Pending for another review.
      let uploaded: { path: string; url: string } | null = null;
      let proofName = "";
      if (editing.file) {
        const prepared = await prepareProof(editing.file);
        uploaded = await uploadProof(studentId, prepared);
        proofName = prepared.name;
      }
      const next = load<SchoolActivity[]>(ACT_KEY, []).map((a) =>
        a.id === editing.id
          ? {
              ...a,
              title: cleanTitle,
              activityDate: editing.date,
              proofPath: uploaded?.path ?? a.proofPath,
              proofName: uploaded ? proofName : a.proofName,
              proof: uploaded?.url ?? a.proof,
              status: "Pending" as const,
              reviewedOn: undefined,
              rejectionReason: "",
            }
          : a
      );
      saveList(next);
      if (uploaded && editing.proofPath && editing.proofPath !== uploaded.path) {
        deleteProof(editing.proofPath);
      }
      setEditing(null);
      setError("");
      toast("Activity updated and sent for approval.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the activity.");
    } finally {
      setBusy(false);
    }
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
        <h1>School Activities</h1>

        <div className="stats">
          <div className="stat">
            <div className="stat-label">School activity hours</div>
            <div className="stat-value">
              {round2(approved)}
              <span className="stat-of"> / {ACTIVITY_REQUIRED_HOURS}</span>
            </div>
            <div className="progress progress-sm" aria-hidden="true">
              <div
                className={done ? "progress-bar done" : "progress-bar"}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="stat-sub">
              {done
                ? "Requirement completed."
                : pending > 0
                  ? `${pending} waiting for admin approval`
                  : `${HOURS_PER_ATTENDANCE} hrs per attendance`}
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">Total requirement</div>
            <div className="stat-value">
              400<span className="stat-of"> hrs</span>
            </div>
            <div className="stat-sub">
              {student?.requiredHours ?? 350} OJT + {ACTIVITY_REQUIRED_HOURS} school activities.
              Tracked separately.
            </div>
          </div>
        </div>

        <h2>Add an activity</h2>
        <form onSubmit={submit}>
          <div className="form-grid">
            <label>
              Title of activity
              <input
                className="input"
                type="text"
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Tree planting"
              />
            </label>
            <label>
              Date of activity
              <input
                className="input"
                type="date"
                max={todayIso()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>
          <label className="block-label" style={{ marginTop: 12 }}>
            Proof (photo or PDF, up to 5 MB)
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <p className="muted" style={{ marginTop: 0 }}>
            One attendance = <strong>{HOURS_PER_ATTENDANCE} hours</strong>. Photos are resized
            automatically. An admin checks your proof before the hours count.
          </p>
          {error && <p className="error">{error}</p>}
          <button className="btn-add" type="submit" disabled={busy}>
            {busy ? "Uploading..." : "Submit activity"}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>My activities</h2>
        {mine.length === 0 ? (
          <EmptyState
            title="No activities yet"
            hint="Add your first school activity above. It will appear here while it waits for approval."
          />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Activity</th>
                  <th>Hours</th>
                  <th>Proof</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {mine.map((a) => (
                  <tr key={a.id}>
                    <td>{formatDate(a.activityDate)}</td>
                    <td>
                      {a.title}
                      {a.status === "Rejected" && a.rejectionReason && (
                        <div className="muted">Reason: {a.rejectionReason}</div>
                      )}
                    </td>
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
                    </td>
                    <td>
                      {a.status !== "Approved" ? (
                        <div className="cell-actions">
                          <button
                            className="cell-detail"
                            type="button"
                            onClick={() => {
                              setError("");
                              setEditing({
                                id: a.id,
                                title: a.title,
                                date: a.activityDate,
                                proofPath: a.proofPath,
                                file: null,
                              });
                            }}
                          >
                            {a.status === "Rejected" ? "Fix & resubmit" : "Edit"}
                          </button>
                          <button
                            className="cell-detail danger"
                            type="button"
                            onClick={() => setDel(a)}
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <span className="muted">Locked</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted" style={{ marginBottom: 0 }}>
          You can edit or delete an activity while it is Pending or Rejected. Fixing a rejected entry
          sends it back for approval. Approved activities are locked.
        </p>
      </div>

      {editing && (
        <ConfirmDialog
          title="Edit activity"
          confirmLabel={busy ? "Saving..." : "Save changes"}
          confirmDisabled={busy}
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
              max={todayIso()}
              value={editing.date}
              onChange={(e) => setEditing({ ...editing, date: e.target.value })}
            />
          </label>
          <label className="block-label">
            {editing.file ? `New proof: ${editing.file.name}` : "Replace proof (optional)"}
            <input
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) =>
                setEditing({ ...editing, file: e.target.files?.[0] ?? null })
              }
            />
          </label>
          <p className="muted" style={{ marginTop: 0 }}>
            Saving sends this activity back to Pending for the admin to check again.
          </p>
          {error && <p className="error">{error}</p>}
        </ConfirmDialog>
      )}

      {del && (
        <ConfirmDialog
          danger
          title="Remove this activity?"
          message={
            <>
              Remove <strong>{del.title}</strong> from {formatDate(del.activityDate)}? The uploaded
              proof will be deleted too.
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
