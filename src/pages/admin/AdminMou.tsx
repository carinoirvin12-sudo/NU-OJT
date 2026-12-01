import { useState } from "react";
import { load, save, formatDate } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import { useSection } from "../../lib/useSection";
import { toast } from "../../lib/toast";
import { MOU_KEY, MOU_STATUSES, DEFAULT_MOU, loadMou, mouOf, mouChip, todayISO } from "../../lib/mou";
import type { MouRecord, MouStatus } from "../../lib/mou";
import EmptyState from "../../components/EmptyState";
import "../mou.css";

const NO_SECTION = "No section";

export default function AdminMou() {
  const students = load<Student[]>("ojt_students", []);
  const [mou, setMou] = useState<MouRecord[]>(() => loadMou());
  const [search, setSearch] = useState("");

  const sectionOf = (st: Student) => st.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [section, setSectionPick] = useSection(sections);

  function setStatus(st: Student, status: MouStatus) {
    const rest = mou.filter((m) => m.studentId !== st.id);
    // "For signature" is where everyone starts, so choosing it clears the record.
    const next = status === DEFAULT_MOU ? rest : [...rest, { studentId: st.id, status, updatedOn: todayISO() }];
    save(MOU_KEY, next);
    setMou(next);
    toast(`${st.name}: ${status}.`);
  }

  if (students.length === 0) {
    return (
      <div className="card">
        <h1>MOU</h1>
        <EmptyState title="No students yet" hint="Add a student first in the Students tab." />
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const inSection = students
    .filter((st) => sectionOf(st) === section)
    .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name));
  const rows = inSection.filter(
    (st) =>
      !q ||
      st.name.toLowerCase().includes(q) ||
      st.studentNo.toLowerCase().includes(q) ||
      (st.company ?? "").toLowerCase().includes(q)
  );
  const count = (s: MouStatus) => inSection.filter((st) => mouOf(mou, st.id).status === s).length;

  /**
   * Three circles, one per status. The solid one is where the student is now; the steps before it
   * show a lighter green tick, so you can see they are already done before the next step.
   */
  const circles = (st: Student, where: "table" | "card") =>
    MOU_STATUSES.map((s, i) => {
      const current = MOU_STATUSES.indexOf(mouOf(mou, st.id).status);
      const on = i === current;
      const done = i < current;
      const radio = (
        <label className={`mou-circle${on ? ` is-on mou-on-${i}` : done ? " is-done" : ""}${where === "card" ? " with-text" : ""}`}>
          <input
            type="radio"
            name={`mou-${where}-${st.id}`}
            checked={on}
            onChange={() => setStatus(st, s)}
            aria-label={`${st.name}: ${s}${done ? " (done)" : ""}`}
          />
          <span className="mou-dot" aria-hidden="true">
            {on || done ? "\u2713" : ""}
          </span>
          {where === "card" && <span>{s}</span>}
        </label>
      );
      return where === "table" ? (
        <td className="mou-cell" key={s}>
          {radio}
        </td>
      ) : (
        <div key={s}>{radio}</div>
      );
    });

  return (
    <div className="card grid-card">
      <h1>MOU</h1>
      <p className="muted">
        Set where each student's MOU stands. They can see their status in their own account.
      </p>

      <div className="pager section-tabs">
        {sections.map((sec) => (
          <button
            key={sec}
            className={sec === section ? "active" : ""}
            onClick={() => {
              setSectionPick(sec);
              setSearch("");
            }}
          >
            {sec} ({students.filter((st) => sectionOf(st) === sec).length})
          </button>
        ))}
      </div>

      <input
        className="input"
        type="search"
        aria-label="Search students"
        placeholder="Search name, student no., or company..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <p className="muted">
        {section}: {count("Notarized")} notarized &middot; {count("Signed and printed")} signed and
        printed &middot; {count("For signature")} for signature
      </p>

      {rows.length === 0 ? (
        <p className="muted">No students match your search.</p>
      ) : (
        <>
          <table className="records-table">
            <thead>
              <tr>
                <th>Company</th>
                <th>Name</th>
                <th>Student No.</th>
                {MOU_STATUSES.map((s) => (
                  <th className="mou-cell" key={s}>
                    {s}
                  </th>
                ))}
                <th>Last updated</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((st) => {
                const { updatedOn } = mouOf(mou, st.id);
                return (
                  <tr key={st.id}>
                    <td className="mou-company-cell">{st.company || "—"}</td>
                    <td>{st.name}</td>
                    <td>{st.studentNo}</td>
                    {circles(st, "table")}
                    <td>{updatedOn ? formatDate(updatedOn) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <ul className="record-cards">
            {rows.map((st) => {
              const { status, updatedOn } = mouOf(mou, st.id);
              return (
                <li className="record-card" key={st.id}>
                  <div className="record-card-top">
                    <strong>{st.company || "No company"}</strong>
                    <span className={mouChip(status)}>{status}</span>
                  </div>
                  <div className="record-meta">{st.name}</div>
                  <div className="record-meta">{st.studentNo}</div>
                  {updatedOn && <div className="record-meta">Updated {formatDate(updatedOn)}</div>}
                  <div className="mou-circles">{circles(st, "card")}</div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}