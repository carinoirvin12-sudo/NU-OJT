import { useMemo, useRef, useState } from "react";
import { formatDate, load, save } from "../../lib/storage";
import type { DtrRecord, Student } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import {
  ACT_KEY,
  ACTIVITY_REQUIRED_HOURS,
  OJT_HOURS_PER_TERM,
  activityRequirement,
  countedHoursAcrossTerms,
  countedInTerm,
  deleteProof,
  perTermBreakdown,
  prepareProof,
  termCount,
  termOf,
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

const newId = () =>
  crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export default function StudentActivities() {
  const version = useDataVersion();
  const [tick, setTick] = useState(0);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [hours, setHours] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [activeTerm, setActiveTerm] = useState(1);
  const [editing, setEditing] = useState<{
    id: string;
    title: string;
    date: string;
    hours: string;
    term: number;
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

  // 350 OJT hours is the standard each term; fall back to it when a student has none set.
  const requiredOjt =
    student?.requiredHours && student.requiredHours > 0 ? student.requiredHours : OJT_HOURS_PER_TERM;
  const terms = termCount(requiredOjt);
  const termList = Array.from({ length: terms }, (_, i) => i + 1);
  const currentTerm = Math.min(Math.max(activeTerm, 1), terms);

  // OJT hours are split into terms in order (first 350 = Term 1, next 350 = Term 2).
  const totalOjt = load<DtrRecord[]>("ojt_dtr_records", [])
    .filter((r) => r.studentId === studentId)
    .reduce((sum, r) => sum + r.totalHours, 0);
  const ojtByTerm = perTermBreakdown(totalOjt, OJT_HOURS_PER_TERM, terms);
  const ojtThisTerm = ojtByTerm[currentTerm - 1] ?? 0;
  const ojtDoneThisTerm = ojtThisTerm >= OJT_HOURS_PER_TERM;

  // School activities are tagged by term, so each term has its own 0 / 50.
  const countedThisTerm = countedInTerm(mine, currentTerm);
  const pct = Math.min(100, (countedThisTerm / ACTIVITY_REQUIRED_HOURS) * 100);
  const done = countedThisTerm >= ACTIVITY_REQUIRED_HOURS;
  const actRequired = activityRequirement(requiredOjt); // 50 per term
  const countedAll = countedHoursAcrossTerms(mine, terms);
  const mineThisTerm = mine.filter((a) => termOf(a) === currentTerm);

  const dirty = !!(title.trim() || date || hours || file || editing);
  useDirty("student-activities-form", dirty);

  function saveList(next: SchoolActivity[]) {
    save(ACT_KEY, next);
    setTick((n) => n + 1);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const cleanTitle = title.trim();
    const hrs = Number(hours);
    if (!cleanTitle) return setError("Please type the title of the activity.");
    if (!date) return setError("Please pick the date of the activity.");
    if (date > todayIso()) return setError("The date cannot be in the future.");
    if (!hours || !Number.isFinite(hrs) || hrs <= 0) {
      return setError("Please enter the hours rendered (more than 0).");
    }
    if (hrs > 24) return setError("Hours for one activity cannot be more than 24.");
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
        hours: round2(hrs),
        term: currentTerm,
        proofPath: uploaded.path,
        proofName: prepared.name,
        proof: uploaded.url,
        submittedOn: todayIso(),
      };
      saveList([...load<SchoolActivity[]>(ACT_KEY, []), item]);
      setTitle("");
      setDate("");
      setHours("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      toast("Activity saved.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the activity.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (!editing || busy) return;
    const cleanTitle = editing.title.trim();
    const hrs = Number(editing.hours);
    if (!cleanTitle) return setError("Please type the title of the activity.");
    if (!editing.date) return setError("Please pick the date of the activity.");
    if (editing.date > todayIso()) return setError("The date cannot be in the future.");
    if (!editing.hours || !Number.isFinite(hrs) || hrs <= 0) {
      return setError("Please enter the hours rendered (more than 0).");
    }
    if (hrs > 24) return setError("Hours for one activity cannot be more than 24.");

    setBusy(true);
    try {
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
              hours: round2(hrs),
              term: editing.term,
              proofPath: uploaded?.path ?? a.proofPath,
              proofName: uploaded ? proofName : a.proofName,
              proof: uploaded?.url ?? a.proof,
            }
          : a
      );
      saveList(next);
      if (uploaded && editing.proofPath && editing.proofPath !== uploaded.path) {
        deleteProof(editing.proofPath);
      }
      setEditing(null);
      setError("");
      toast("Activity updated.");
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

  const proofLink = (a: SchoolActivity) =>
    a.proof ? (
      <a href={a.proof} target="_blank" rel="noreferrer">
        {/\.pdf$/i.test(a.proofPath) ? "Open PDF" : "View photo"}
      </a>
    ) : (
      <span className="muted">{a.proofName || "Uploaded"}</span>
    );

  const rowActions = (a: SchoolActivity) => (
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
            hours: String(a.hours),
            term: termOf(a),
            proofPath: a.proofPath,
            file: null,
          });
        }}
      >
        Edit
      </button>
      <button className="cell-detail danger" type="button" onClick={() => setDel(a)}>
        Delete
      </button>
    </div>
  );

  return (
    <>
      <div className="card">
        <h1>School Activities</h1>

        {terms > 1 && (
          <div className="pager section-tabs">
            {termList.map((t) => (
              <button
                key={t}
                type="button"
                className={t === currentTerm ? "active" : ""}
                onClick={() => setActiveTerm(t)}
              >
                Term {t}
              </button>
            ))}
          </div>
        )}

        <div className="stats">
          <div className="stat">
            <div className="stat-label">
              {terms > 1 ? `Term ${currentTerm} school activity hours` : "School activity hours"}
            </div>
            <div className="stat-value">
              {round2(countedThisTerm)}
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
                : `Hours are counted up to ${ACTIVITY_REQUIRED_HOURS} for this term.`}
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">
              {terms > 1 ? `Term ${currentTerm} OJT hours` : "OJT hours"}
            </div>
            <div className="stat-value">
              {round2(ojtThisTerm)}
              <span className="stat-of"> / {OJT_HOURS_PER_TERM}</span>
            </div>
            <div className="progress progress-sm" aria-hidden="true">
              <div
                className={ojtDoneThisTerm ? "progress-bar done" : "progress-bar"}
                style={{
                  width: `${Math.min(100, (ojtThisTerm / OJT_HOURS_PER_TERM) * 100)}%`,
                }}
              />
            </div>
            <div className="stat-sub">
              {terms > 1
                ? `${round2(totalOjt)} / ${requiredOjt} OJT hrs overall.`
                : `Required OJT hours for the term.`}
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">Overall requirement</div>
            <div className="stat-value">
              {requiredOjt + actRequired}
              <span className="stat-of"> hrs</span>
            </div>
            <div className="stat-sub">
              {ACTIVITY_REQUIRED_HOURS} school activities / term · {round2(countedAll)} of{" "}
              {actRequired} counted. Tracked separately from OJT.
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
            <label>
              Hours rendered
              <input
                className="input"
                type="number"
                min="0"
                step="any"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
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
            Photos are resized automatically. This activity is saved under{" "}
            <strong>Term {currentTerm}</strong>. Only up to {ACTIVITY_REQUIRED_HOURS} hours per term
            will count toward the requirement.
          </p>
          {error && <p className="error">{error}</p>}
          <button className="btn-add" type="submit" disabled={busy}>
            {busy ? "Saving..." : "Save activity"}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>{terms > 1 ? `My activities — Term ${currentTerm}` : "My activities"}</h2>
        {mineThisTerm.length === 0 ? (
          <EmptyState
            title={terms > 1 ? `No activities in Term ${currentTerm} yet` : "No activities yet"}
            hint="Add your first school activity above. It will appear here right away."
          />
        ) : (
          <>
            <div className="table-scroll">
              <table className="records-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Activity</th>
                    <th>Hours</th>
                    <th>Proof</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {mineThisTerm.map((a) => (
                    <tr key={a.id}>
                      <td>{formatDate(a.activityDate)}</td>
                      <td>{a.title}</td>
                      <td>{round2(a.hours)}</td>
                      <td>{proofLink(a)}</td>
                      <td>{rowActions(a)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="record-cards">
              {mineThisTerm.map((a) => (
                <li className="record-card" key={a.id}>
                  <div className="record-card-top">
                    <strong>{a.title}</strong>
                    <span className="record-hours">{round2(a.hours)} hrs</span>
                  </div>
                  <div className="record-meta">{formatDate(a.activityDate)}</div>
                  <div className="record-meta">Proof: {proofLink(a)}</div>
                  {rowActions(a)}
                </li>
              ))}
            </ul>
          </>
        )}
        {terms > 1 && mineThisTerm.length === 0 && mine.length > 0 && (
          <p className="muted">
            You have activities in other terms. Use the Term 1 / Term 2 buttons above to view them.
          </p>
        )}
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
          {terms > 1 && (
            <label className="block-label">
              Term
              <select
                className="input"
                value={editing.term}
                onChange={(e) => setEditing({ ...editing, term: Number(e.target.value) })}
              >
                {termList.map((t) => (
                  <option key={t} value={t}>
                    Term {t}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block-label">
            {editing.file ? `New proof: ${editing.file.name}` : "Replace proof (optional)"}
            <input
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => setEditing({ ...editing, file: e.target.files?.[0] ?? null })}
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