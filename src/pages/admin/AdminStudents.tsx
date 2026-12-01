import { useEffect, useRef, useState } from "react";
import readXlsxFile from "read-excel-file/browser";
import { Link } from "react-router-dom";
import { load, save } from "../../lib/storage";
import type { Student, DtrRecord, WeeklyReport } from "../../lib/storage";
import {
  createStudentAccount,
  createStudentsBulk,
  usernameFromStudentNo,
  tempPasswordFor,
  resetStudentPassword,
  deleteStudentAccount,
  deleteStudentsBulk,
  getAccounts,
  getCredentials,
  getCurrentAccount,
} from "../../lib/auth";
import { parseDtrSheet, studentsFromRows } from "../../lib/dtrImport";
import { toast } from "../../lib/toast";
import { useSection } from "../../lib/useSection";
import type { StudentImport } from "../../lib/dtrImport";
import ConfirmDialog from "../../components/ConfirmDialog";
import PasswordInput from "../../components/PasswordInput";

const empty = {
  name: "",
  studentNo: "",
  company: "",
  section: "",
  requiredHours: "",
  username: "",
  password: "",
};
const SECTIONS = ["ITE401", "ITE402", "ITE403"];

export default function AdminStudents() {
  const [students, setStudents] = useState<Student[]>(() => load("ojt_students", []));
  const [accounts, setAccounts] = useState(() => getAccounts());
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creds, setCreds] = useState<{
    section: string;
    rows: { name: string; studentNo: string; username: string; password: string | null; state: string }[];
  } | null>(null);
  const [credBusy, setCredBusy] = useState("");

  // While the credentials sheet is open, printing shows only that sheet.
  useEffect(() => {
    document.body.classList.toggle("print-credentials", !!creds);
    return () => document.body.classList.remove("print-credentials");
  }, [creds]);
  const dtr = load<DtrRecord[]>("ojt_dtr_records", []);
  const [editing, setEditing] = useState<{
    id: string;
    name: string;
    studentNo: string;
    company: string;
    section: string;
    requiredHours: string;
  } | null>(null);
  const [editError, setEditError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [imp, setImp] = useState<{ fileName: string; list: StudentImport[] } | null>(null);
  const [impHours, setImpHours] = useState("486");
  const [impMsg, setImpMsg] = useState("");
  const [impDone, setImpDone] = useState(false);
  const [wipe, setWipe] = useState<"section" | "all" | null>(null);
  const [wipeText, setWipeText] = useState("");
  const [impErr, setImpErr] = useState("");
  const [impProg, setImpProg] = useState<{ done: number; total: number } | null>(null);
  const [reading, setReading] = useState(false);

  // Confirmation popups
  const [delTarget, setDelTarget] = useState<Student | null>(null);
  const [resetTarget, setResetTarget] = useState<{ s: Student; pw: string } | null>(null);

  const NO_SECTION = "No section";
  const sectionOf = (s: Student) => s.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [section, setSectionPick] = useSection(sections);
  // Same order as the Excel (by row), then by name for students added by hand.
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("excel");
  const [showBy, setShowBy] = useState("all");
  const q = search.trim().toLowerCase();
  // While searching, look through ALL sections; otherwise show the chosen section.
  const listed = students
    .filter((s) =>
      q
        ? s.name.toLowerCase().includes(q) ||
          s.studentNo.toLowerCase().includes(q) ||
          (usernameOf(s.id) ?? "").includes(q)
        : sectionOf(s) === section
    )
    .sort(
      (a, b) =>
        (q ? sectionOf(a).localeCompare(sectionOf(b)) : 0) ||
        (a.order ?? 1e9) - (b.order ?? 1e9) ||
        a.name.localeCompare(b.name)
    );

  const isDoneStudent = (s: Student) => s.requiredHours > 0 && hoursOf(s.id) >= s.requiredHours;
  const shown = listed
    .filter((s) => {
      if (showBy === "completed") return isDoneStudent(s);
      if (showBy === "notyet") return !isDoneStudent(s);
      if (showBy === "nohours") return hoursOf(s.id) === 0;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "hours-desc") return hoursOf(b.id) - hoursOf(a.id);
      if (sortBy === "hours-asc") return hoursOf(a.id) - hoursOf(b.id);
      return 0; // keep the Excel order
    });

  const knownNos = new Set(students.map((s) => s.studentNo.trim().toLowerCase()));
  const impNew = imp ? imp.list.filter((x) => !knownNos.has(x.studentNo.toLowerCase())) : [];
  // Students already in the system but without a section: the Excel sheet name fills it in.
  const impBackfill = imp
    ? imp.list.filter((x) =>
        students.some(
          (s) =>
            s.studentNo.trim().toLowerCase() === x.studentNo.toLowerCase() &&
            (s.section !== x.sheet || s.order !== x.rowNo)
        )
      )
    : [];

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImpMsg("");
    setImpDone(false);
    setImpErr("");
    setReading(true);
    try {
      const sheets = await readXlsxFile(file);
      const rows = sheets.flatMap(
        (sh) => parseDtrSheet(sh.sheet, sh.data as unknown[][])?.rows ?? []
      );
      if (rows.length === 0) {
        setImp(null);
        setImpErr('No student list found. The sheet needs "Student Number" and "DTR Hours" headers.');
        return;
      }
      setImp({ fileName: file.name, list: studentsFromRows(rows) });
    } catch {
      setImp(null);
      setImpErr("Could not read that file. Please use an .xlsx file.");
    } finally {
      setReading(false);
    }
  }

  async function confirmImport() {
    if (!imp || impNew.length + impBackfill.length === 0) return;
    const hours = Number(impHours);
    if (!(hours >= 0)) {
      setImpErr("Required hours must be 0 or more.");
      return;
    }
    setBusy(true);
    setImpErr("");
    if (impBackfill.length > 0) {
      const byNo = new Map(impBackfill.map((x) => [x.studentNo.toLowerCase(), x]));
      const cur = load<Student[]>("ojt_students", []).map((s) => {
        const x = byNo.get(s.studentNo.trim().toLowerCase());
        if (!x) return s;
        return { ...s, section: x.sheet, order: x.rowNo };
      });
      save("ojt_students", cur);
    }
    const res = await createStudentsBulk(
      impNew.map((x) => ({
        name: x.name,
        studentNo: x.studentNo,
        company: "",
        requiredHours: hours,
        section: x.sheet,
        order: x.rowNo,
      })),
      (done, total) => setImpProg({ done, total })
    );
    setBusy(false);
    setImpProg(null);
    if (typeof res === "string") {
      setImpErr(res);
      return;
    }
    setStudents(load("ojt_students", []));
    setAccounts(getAccounts());
    // The DTR, Weekly Reports and Dashboard pages read this same list, grouped by section.
    const skippedNos = new Set(res.skipped.map((x) => x.studentNo));
    const perSection = new Map<string, number>();
    for (const x of [...impNew.filter((n) => !skippedNos.has(n.studentNo)), ...impBackfill]) {
      perSection.set(x.sheet, (perSection.get(x.sheet) ?? 0) + 1);
    }
    const firstSection = [...perSection.keys()].sort()[0];
    if (firstSection) setSectionPick(firstSection); // DTR opens on this section
    setImpDone(true);
    setImpMsg(
      `Created ${res.created} student account${res.created === 1 ? "" : "s"}.` +
        (perSection.size
          ? ` In the DTR page: ${[...perSection].sort().map(([sec, n]) => `${sec} (${n})`).join(", ")}.`
          : "") +
        (impBackfill.length ? ` Section and order set for ${impBackfill.length} existing student${impBackfill.length === 1 ? "" : "s"}.` : "") +
        (res.skipped.length ? ` Skipped ${res.skipped.length}: ${res.skipped.slice(0, 5).map((x) => `${x.studentNo} (${x.reason})`).join("; ")}${res.skipped.length > 5 ? "..." : ""}` : "")
    );
    setImp(null);
    toast(`Created ${res.created} student account${res.created === 1 ? "" : "s"}.`);
  }

  async function openCredentials() {
    const list = students
      .filter((x) => sectionOf(x) === section)
      .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name));
    setCredBusy("Checking passwords...");
    const res = await getCredentials(
      list.map((x) => x.id),
      (done, total) => setCredBusy(`Checking passwords... ${done} / ${total}`)
    );
    setCredBusy("");
    if (typeof res === "string") {
      toast(res, "error");
      return;
    }
    window.scrollTo({ top: 0 });
    setCreds({
      section,
      rows: res.map((c) => {
        const st = list.find((x) => x.id === c.studentId);
        return {
          name: st?.name ?? "",
          studentNo: st?.studentNo ?? "",
          username: c.username,
          password: c.password,
          state: c.state,
        };
      }),
    });
  }

  function usernameOf(studentId: string) {
    return accounts.find((a) => a.studentId === studentId)?.username ?? null;
  }

  function hoursOf(id: string) {
    return dtr.filter((r) => r.studentId === id).reduce((sum, r) => sum + r.totalHours, 0);
  }

  function startEdit(s: Student) {
    setEditing({
      id: s.id,
      name: s.name,
      studentNo: s.studentNo,
      company: s.company,
      section: s.section ?? "",
      requiredHours: String(s.requiredHours),
    });
    setEditError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function saveEdit() {
    if (!editing) return;
    if (getCurrentAccount()?.role !== "admin") {
      setEditError("Only an admin can edit students.");
      return;
    }
    const name = editing.name.trim();
    const studentNo = editing.studentNo.trim();
    const company = editing.company.trim();
    const requiredHours = Number(editing.requiredHours) || 0;
    if (!name || !studentNo) {
      setEditError("Name and student number are required.");
      return;
    }
    if (requiredHours < 0) {
      setEditError("Required hours cannot be negative.");
      return;
    }
    if (students.some((x) => x.id !== editing.id && x.studentNo === studentNo)) {
      setEditError("Student number already exists.");
      return;
    }
    const next = students.map((x) =>
      x.id === editing.id
        ? { ...x, name, studentNo, company, requiredHours, section: editing.section.trim() || undefined }
        : x
    );
    setStudents(next);
    save("ojt_students", next);
    setEditing(null);
    setEditError("");
    toast("Student saved.");
  }

  async function add() {
    setError("");
    setBusy(true);
    const err = await createStudentAccount({
      ...form,
      requiredHours: Number(form.requiredHours) || 0,
    });
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    setStudents(load("ojt_students", []));
    setAccounts(getAccounts());
    setForm(empty);
    toast("Student account created.");
  }

  async function doReset() {
    if (!resetTarget || !resetTarget.pw) return;
    const { s, pw } = resetTarget;
    setResetTarget(null);
    const err = await resetStudentPassword(s.id, pw);
    if (err) toast(err, "error");
    else toast("Password reset. The student must change it on next login.");
  }

  function wipeStudents() {
    const target =
      wipe === "all" ? students : students.filter((x) => sectionOf(x) === section);
    if (target.length === 0 || wipeText.trim().toUpperCase() !== "DELETE") return;
    const res = deleteStudentsBulk(target.map((x) => x.id));
    if (typeof res === "string") {
      toast(res, "error");
      return;
    }
    if (wipe === "all") save("ojt_report_weeks", 0); // also reset the added week columns
    setStudents(load("ojt_students", []));
    setAccounts(getAccounts());
    setEditing(null);
    setCreds(null);
    setWipe(null);
    setWipeText("");
    toast(`Deleted ${res} student${res === 1 ? "" : "s"} and their records.`);
  }

  function doRemove(id: string) {
    if (editing?.id === id) setEditing(null);
    const next = students.filter((s) => s.id !== id);
    setStudents(next);
    save("ojt_students", next);
    deleteStudentAccount(id);
    setAccounts(getAccounts());
    save("ojt_dtr_records", dtr.filter((r) => r.studentId !== id));
    save(
      "ojt_reports",
      load<WeeklyReport[]>("ojt_reports", []).filter((r) => r.studentId !== id)
    );
    save(
      "ojt_evaluations",
      load<{ studentId: string }[]>("ojt_evaluations", []).filter((r) => r.studentId !== id)
    );
    save(
      "ojt_mou",
      load<{ studentId: string }[]>("ojt_mou", []).filter((r) => r.studentId !== id)
    );
    // Application form and its 2x2 photo
    save(
      "ojt_applications",
      load<{ studentId: string }[]>("ojt_applications", []).filter((r) => r.studentId !== id)
    );
    toast("Student deleted.");
  }

  return (
    <>
      {editing && (
        <div className="card">
          <h1>Edit Student</h1>
          <div className="form-grid">
            <label>
              Name
              <input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <label>
              Student No.
              <input
                value={editing.studentNo}
                onChange={(e) => setEditing({ ...editing, studentNo: e.target.value })}
              />
            </label>
            <label>
              Company
              <input
                value={editing.company}
                onChange={(e) => setEditing({ ...editing, company: e.target.value })}
              />
            </label>
            <label>
              Section
              <select
                value={editing.section}
                onChange={(e) => setEditing({ ...editing, section: e.target.value })}
              >
                <option value="">No section</option>
                {SECTIONS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Required Hours
              <input
                type="number"
                min="0"
                value={editing.requiredHours}
                onChange={(e) => setEditing({ ...editing, requiredHours: e.target.value })}
              />
            </label>
          </div>
          {editError && <p className="error">{editError}</p>}
          <button className="btn-add" onClick={saveEdit}>
            Save Changes
          </button>
          <button className="btn-link" onClick={() => setEditing(null)}>
            Cancel
          </button>
        </div>
      )}

      {creds && (
        <div className="card credentials-sheet">
          <h1>Student Accounts - {creds.section}</h1>
          <p className="muted">
            Log in with the username and temporary password, then choose a new password. Keep this
            sheet private.
          </p>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Student No.</th>
                <th>Username</th>
                <th>Temporary password</th>
              </tr>
            </thead>
            <tbody>
              {creds.rows.map((r, i) => (
                <tr key={r.studentNo}>
                  <td>{i + 1}</td>
                  <td>{r.name}</td>
                  <td>{r.studentNo}</td>
                  <td>{r.username}</td>
                  <td>
                    {r.password ? (
                      <strong>{r.password}</strong>
                    ) : r.state === "changed" ? (
                      <span className="muted">Already changed by the student</span>
                    ) : (
                      <span className="muted">Set by the admin</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="no-print" style={{ marginTop: 12 }}>
            <button className="btn-add" onClick={() => window.print()}>
              Print
            </button>{" "}
            <button
              className="btn-link"
              onClick={() => {
                setCreds(null);
                window.scrollTo({ top: 0 });
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <h1>Import Students from Excel</h1>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx"
          style={{ display: "none" }}
          onChange={onPickFile}
        />
        {!imp && (
          <>
            <p>
              Creates all accounts at once from the DTR Excel (name and student number). Students
              already in the system are skipped.
            </p>
            <button
              className="btn-add"
              onClick={() => fileRef.current?.click()}
              disabled={busy || reading}
            >
              {reading ? "Reading file..." : "Choose Excel file"}
            </button>
          </>
        )}
        {reading && (
          <div className="inline-status">
            <div className="spinner" role="status" aria-label="Loading" />
            <span>Reading Excel file...</span>
          </div>
        )}
        {imp && (
          <>
            <p className="muted">
              {imp.fileName}: {imp.list.length} students found, {impNew.length} new,{" "}
              {imp.list.length - impNew.length} already in the system. Sections:{" "}
              {[...new Set(imp.list.map((x) => x.sheet))].join(", ")}.
            </p>
            {impNew.length > 0 && (
              <>
                <div className="form-grid">
                  <label>
                    Required Hours (for all)
                    <input
                      type="number"
                      min="0"
                      value={impHours}
                      onChange={(e) => setImpHours(e.target.value)}
                    />
                  </label>
                </div>
                <p>
                  Username = student number without the dash (example:{" "}
                  <strong>{usernameFromStudentNo(impNew[0].studentNo)}</strong>). Temporary password
                  = "ojt" + that number (example:{" "}
                  <strong>{tempPasswordFor(impNew[0].studentNo)}</strong>). Each student must change
                  it on first login. Company can be set later with Edit.
                </p>
              </>
            )}
            <button
              className="btn-add"
              onClick={confirmImport}
              disabled={busy || impNew.length + impBackfill.length === 0}
            >
              {busy
                ? impProg
                  ? `Creating accounts... ${impProg.done} / ${impProg.total}`
                  : "Please wait..."
                : impNew.length > 0
                  ? `Create ${impNew.length} account${impNew.length === 1 ? "" : "s"}`
                  : `Set section/order for ${impBackfill.length} student${impBackfill.length === 1 ? "" : "s"}`}
            </button>
            <button className="btn-link" onClick={() => setImp(null)} disabled={busy}>
              Cancel
            </button>
            {impProg && (
              <div className="import-progress">
                <div className="progress progress-sm" aria-hidden="true">
                  <div
                    className="progress-bar"
                    style={{
                      width: `${impProg.total > 0 ? (impProg.done / impProg.total) * 100 : 0}%`,
                    }}
                  />
                </div>
                <span className="stat-sub">
                  Creating accounts... {impProg.done} / {impProg.total}. Please keep this page open.
                </span>
              </div>
            )}
          </>
        )}
        {impErr && <p className="error">{impErr}</p>}
        {impMsg && (
          <p className="success">
            {impMsg} {impDone && <Link to="/admin/dtr">View in DTR</Link>}
          </p>
        )}
      </div>

      <div className="card">
        <h1>Create Student Account</h1>
        <div className="form-grid">
          <label>
            Name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            Student No.
            <input value={form.studentNo} onChange={(e) => setForm({ ...form, studentNo: e.target.value })} />
          </label>
          <label>
            Company
            <input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
          </label>
          <label>
            Section
            <select value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}>
              <option value="">No section</option>
              {SECTIONS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Required Hours
            <input
              type="number"
              min="0"
              value={form.requiredHours}
              onChange={(e) => setForm({ ...form, requiredHours: e.target.value })}
            />
          </label>
          <label>
            Username
            <input
              autoComplete="off"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
            />
          </label>
          <label>
            Initial Password
            <input
              autoComplete="off"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </label>
        </div>
        <p>The student must change this password on their first login.</p>
        {error && <p className="error">{error}</p>}
        <button className="btn-add" onClick={add} disabled={busy}>
          {busy ? "Please wait..." : "Create Account"}
        </button>
      </div>

      <div className="card grid-card">
        <h1>Students</h1>
        {students.length > 0 && (
          <input
            className="input"
            type="search"
            placeholder="Search name, student no., or username..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 360, marginTop: 8 }}
          />
        )}
        {q && <p className="muted">Searching all sections.</p>}
        {students.length > 0 && (
          <div className="pager section-tabs">
            {sections.map((sec) => (
              <button
                key={sec}
                className={!q && sec === section ? "active" : ""}
                onClick={() => {
                  setSectionPick(sec);
                  setSearch("");
                }}
              >
                {sec} ({students.filter((s) => sectionOf(s) === sec).length})
              </button>
            ))}
          </div>
        )}
        {students.length > 0 && (
          <div className="dtr-filters">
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
              <select value={showBy} onChange={(e) => setShowBy(e.target.value)}>
                <option value="all">All students</option>
                <option value="completed">Completed</option>
                <option value="notyet">Not yet completed</option>
                <option value="nohours">No hours yet</option>
              </select>
            </label>
            <span className="muted">
              Showing {shown.length} of {listed.length}
            </span>
          </div>
        )}
        {students.length > 0 && (
          <div style={{ margin: "10px 0" }}>
            <button className="btn-link" onClick={openCredentials} disabled={!!credBusy}>
              {credBusy || `Credentials sheet for ${section}`}
            </button>
          </div>
        )}
        {students.length === 0 ? (
          <p>No students yet.</p>
        ) : (
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Student No.</th>
                <th>Section</th>
                <th>Username</th>
                <th>Hours</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={7}>No students match your search or filter.</td>
                </tr>
              )}
              {shown.map((s, i) => (
                <tr key={s.id}>
                  <td>{i + 1}</td>
                  <td>{s.name}</td>
                  <td>{s.studentNo}</td>
                  <td>{s.section ?? "—"}</td>
                  <td>{usernameOf(s.id) ?? "No account"}</td>
                  <td>
                    {hoursOf(s.id)}
                    {s.requiredHours > 0 && ` / ${s.requiredHours}`} hrs
                  </td>
                  <td>
                    <button onClick={() => startEdit(s)}>Edit</button>{" "}
                    {usernameOf(s.id) && (
                      <>
                        <button onClick={() => setResetTarget({ s, pw: "" })}>Reset Password</button>{" "}
                      </>
                    )}
                    <button className="btn-danger" onClick={() => setDelTarget(s)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {students.length > 0 && (
        <div className="card">
          <h2>Delete many students</h2>
          <p className="muted">
            Deletes the students, their accounts, DTR hours, and weekly reports. Your admin account is
            not affected. This cannot be undone.
          </p>
          {!wipe && (
            <>
              <button className="btn-danger" onClick={() => setWipe("section")}>
                Delete all in {section} ({students.filter((x) => sectionOf(x) === section).length})
              </button>{" "}
              <button className="btn-danger" onClick={() => setWipe("all")}>
                Delete ALL students ({students.length})
              </button>
            </>
          )}
          {wipe && (
            <div className="import-summary">
              <p>
                This will delete{" "}
                <strong>
                  {wipe === "all"
                    ? `all ${students.length} students`
                    : `${students.filter((x) => sectionOf(x) === section).length} students in ${section}`}
                </strong>{" "}
                with their accounts and records. Type <strong>DELETE</strong> to confirm.
              </p>
              <input
                className="input"
                value={wipeText}
                placeholder="DELETE"
                onChange={(e) => setWipeText(e.target.value)}
                style={{ maxWidth: 200 }}
              />{" "}
              <button
                className="btn-danger"
                disabled={wipeText.trim().toUpperCase() !== "DELETE"}
                onClick={wipeStudents}
              >
                Delete
              </button>{" "}
              <button
                className="btn-link"
                onClick={() => {
                  setWipe(null);
                  setWipeText("");
                }}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      )}

      {delTarget && (
        <ConfirmDialog
          danger
          title="Delete this student?"
          message={
            <>
              This permanently deletes <strong>{delTarget.name}</strong> ({delTarget.studentNo}), their
              account, {hoursOf(delTarget.id)} recorded hrs, and their weekly reports. This cannot be
              undone.
            </>
          }
          confirmLabel="Delete student"
          onConfirm={() => {
            doRemove(delTarget.id);
            setDelTarget(null);
          }}
          onCancel={() => setDelTarget(null)}
        />
      )}

      {resetTarget && (
        <ConfirmDialog
          title="Reset password"
          message={
            <>
              Set a new temporary password for <strong>{resetTarget.s.name}</strong>. They must change
              it on their next login.
            </>
          }
          confirmLabel="Reset password"
          confirmDisabled={!resetTarget.pw}
          onConfirm={doReset}
          onCancel={() => setResetTarget(null)}
        >
          <label className="block-label">
            New temporary password
            <PasswordInput
              autoFocus
              autoComplete="new-password"
              value={resetTarget.pw}
              onChange={(e) => setResetTarget({ ...resetTarget, pw: e.target.value })}
            />
          </label>
        </ConfirmDialog>
      )}
    </>
  );
}