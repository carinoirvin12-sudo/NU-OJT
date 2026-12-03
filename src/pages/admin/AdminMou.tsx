import { useState } from "react";
import { load, save, formatDate } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import { useSection } from "../../lib/useSection";
import { toast } from "../../lib/toast";
import { MOU_KEY, MOU_STATUSES, DEFAULT_MOU, loadMou, mouOf, mouChip, todayISO } from "../../lib/mou";
import type { MouRecord, MouStatus } from "../../lib/mou";
import EmptyState from "../../components/EmptyState";
import "../mou.css";

const ALL = "All";
const NO_SECTION = "No section";
const NO_COMPANY = "No company";

/** One company and the students who are interns there. */
type Group = { key: string; name: string; all: Student[]; shown: Student[] };

export default function AdminMou() {
  const students = load<Student[]>("ojt_students", []);
  const [mou, setMou] = useState<MouRecord[]>(() => loadMou());
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string[]>([]); // companies that are expanded

  const sectionOf = (st: Student) => st.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [view, setViewPick] = useSection([ALL, ...sections], ALL);

  function persist(next: MouRecord[]) {
    save(MOU_KEY, next);
    setMou(next);
  }

  function setStatus(st: Student, status: MouStatus) {
    const rest = mou.filter((m) => m.studentId !== st.id);
    // "For signature" is where everyone starts, so choosing it clears the record.
    persist(status === DEFAULT_MOU ? rest : [...rest, { studentId: st.id, status, updatedOn: todayISO() }]);
    toast(`${st.name}: ${status}.`);
  }

  /** Sets every intern of a company at once (the MOU is really with the company). Can be undone. */
  function setMany(list: Student[], status: MouStatus, company: string) {
    const before = mou;
    const ids = new Set(list.map((s) => s.id));
    const rest = mou.filter((m) => !ids.has(m.studentId));
    const today = todayISO();
    persist(
      status === DEFAULT_MOU
        ? rest
        : [...rest, ...list.map((s) => ({ studentId: s.id, status, updatedOn: today }))]
    );
    toast(`${company}: ${list.length} intern${list.length === 1 ? "" : "s"} set to ${status}.`, "success", {
      label: "Undo",
      run: () => persist(before),
    });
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
  const inView = students
    .filter((st) => view === ALL || sectionOf(st) === view)
    .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name));

  // Group the interns by company (ignoring capital letters and extra spaces).
  const byCompany = new Map<string, Group>();
  for (const st of inView) {
    const name = st.company?.trim() || NO_COMPANY;
    const key = name.toLowerCase();
    const g = byCompany.get(key) ?? { key, name, all: [], shown: [] };
    g.all.push(st);
    byCompany.set(key, g);
  }
  const groups = [...byCompany.values()]
    .map((g) => {
      // A search that matches the company shows all its interns; otherwise only matching interns.
      const companyHit = g.name.toLowerCase().includes(q);
      const shown = !q || companyHit
        ? g.all
        : g.all.filter(
            (st) => st.name.toLowerCase().includes(q) || st.studentNo.toLowerCase().includes(q)
          );
      return { ...g, shown };
    })
    .filter((g) => g.shown.length > 0)
    .sort((a, b) =>
      a.name === NO_COMPANY ? 1 : b.name === NO_COMPANY ? -1 : a.name.localeCompare(b.name)
    );

  const statusOf = (st: Student) => mouOf(mou, st.id).status;
  const count = (s: MouStatus) => inView.filter((st) => statusOf(st) === s).length;
  const isOpen = (key: string) => Boolean(q) || open.includes(key);
  const toggle = (key: string) =>
    setOpen(open.includes(key) ? open.filter((k) => k !== key) : [...open, key]);
  const allOpen = groups.length > 0 && groups.every((g) => open.includes(g.key));

  /**
   * Three circles, one per status. The solid one is where the student is now; the steps before it
   * show a lighter green tick, so you can see they are already done before the next step.
   */
  const circles = (st: Student, where: "table" | "card") =>
    MOU_STATUSES.map((s, i) => {
      const current = MOU_STATUSES.indexOf(statusOf(st));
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
            {on || done ? "✓" : ""}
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
        Companies and the students who are interns there. Open a company to set where each intern's MOU
        stands. They can see their status in their own account.
      </p>

      <div className="pager section-tabs">
        {[ALL, ...sections].map((sec) => (
          <button
            key={sec}
            className={sec === view ? "active" : ""}
            onClick={() => {
              setViewPick(sec);
              setSearch("");
            }}
          >
            {sec} ({sec === ALL ? students.length : students.filter((st) => sectionOf(st) === sec).length})
          </button>
        ))}
      </div>

      <div className="head-actions">
        <input
          className="input"
          type="search"
          aria-label="Search companies or students"
          placeholder="Search company, name, or student no..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!q && groups.length > 1 && (
          <button
            className="btn-secondary"
            onClick={() => setOpen(allOpen ? [] : groups.map((g) => g.key))}
          >
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>

      <p className="muted">
        {byCompany.size} {byCompany.size === 1 ? "company" : "companies"} &middot; {inView.length} interns
        &middot; {count("Notarized")} notarized &middot; {count("Signed and printed")} signed and printed
        &middot; {count("For signature")} for signature
      </p>

      {groups.length === 0 ? (
        <p className="muted">No companies or students match your search.</p>
      ) : (
        <ul className="mou-companies">
          {groups.map((g) => {
            const expanded = isOpen(g.key);
            const bodyId = `mou-co-${g.key.replace(/[^a-z0-9]+/g, "-")}`;
            const n = (s: MouStatus) => g.all.filter((st) => statusOf(st) === s).length;
            return (
              <li className="mou-co" key={g.key}>
                <button
                  type="button"
                  className="mou-co-head"
                  aria-expanded={expanded}
                  aria-controls={bodyId}
                  onClick={() => toggle(g.key)}
                >
                  <span className="mou-co-caret" aria-hidden="true">
                    {expanded ? "▾" : "▸"}
                  </span>
                  <span className="mou-co-name">{g.name}</span>
                  <span className="mou-co-count">
                    {g.all.length} intern{g.all.length === 1 ? "" : "s"}
                  </span>
                  <span className="mou-co-chips">
                    {MOU_STATUSES.map((s) =>
                      n(s) > 0 ? (
                        <span key={s} className={mouChip(s)}>
                          {n(s)} {s}
                        </span>
                      ) : null
                    )}
                  </span>
                </button>

                {expanded && (
                  <div className="mou-co-body" id={bodyId}>
                    <div className="mou-bulk">
                      <span className="muted">
                        Set all {g.all.length} intern{g.all.length === 1 ? "" : "s"} to:
                      </span>
                      {MOU_STATUSES.map((s) => (
                        <button
                          key={s}
                          className="btn-secondary"
                          disabled={g.all.every((st) => statusOf(st) === s)}
                          onClick={() => setMany(g.all, s, g.name)}
                        >
                          {s}
                        </button>
                      ))}
                    </div>

                    <div className="table-scroll">
                      <table className="records-table">
                        <thead>
                          <tr>
                            <th>Name</th>
                            <th>Student No.</th>
                            {view === ALL && <th>Section</th>}
                            {MOU_STATUSES.map((s) => (
                              <th className="mou-cell" key={s}>
                                {s}
                              </th>
                            ))}
                            <th>Last updated</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.shown.map((st) => {
                            const { updatedOn } = mouOf(mou, st.id);
                            return (
                              <tr key={st.id}>
                                <td>{st.name}</td>
                                <td>{st.studentNo}</td>
                                {view === ALL && <td>{sectionOf(st)}</td>}
                                {circles(st, "table")}
                                <td>{updatedOn ? formatDate(updatedOn) : "—"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <ul className="record-cards">
                      {g.shown.map((st) => {
                        const { status, updatedOn } = mouOf(mou, st.id);
                        return (
                          <li className="record-card" key={st.id}>
                            <div className="record-card-top">
                              <strong>{st.name}</strong>
                              <span className={mouChip(status)}>{status}</span>
                            </div>
                            <div className="record-meta">
                              {st.studentNo}
                              {view === ALL && <> &middot; {sectionOf(st)}</>}
                            </div>
                            {updatedOn && <div className="record-meta">Updated {formatDate(updatedOn)}</div>}
                            <div className="mou-circles">{circles(st, "card")}</div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}