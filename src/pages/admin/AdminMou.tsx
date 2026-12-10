import { useState } from "react";
import { flushSync } from "react-dom";
import { load, save, formatDate } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import { useSection } from "../../lib/useSection";
import { useStudentFocus } from "../../lib/useStudentFocus";
import { useDataRefresh } from "../../lib/useDataVersion";
import { useDirty } from "../../lib/useDirty";
import { toast } from "../../lib/toast";
import {
  MOU_KEY,
  MOU_STATUSES,
  companyKey,
  loadMou,
  mouRecord,
  mouChip,
  todayISO,
} from "../../lib/mou";
import type { MouRecord, MouStatus } from "../../lib/mou";
import EmptyState from "../../components/EmptyState";
import PrintHeader from "../../components/PrintHeader";
import "../mou.css";

const ALL = "All";
const NO_SECTION = "No section";
const NO_COMPANY = "No company";

/** One company and the students who are interns there. */
type Group = { key: string; name: string; all: Student[]; shown: Student[] };

/** The company details the admin can edit. */
type ContactFields = {
  address: string;
  contactPerson: string;
  contactNumber: string;
  email: string;
};

const fieldsOf = (r: MouRecord): ContactFields => ({
  address: r.address,
  contactPerson: r.contactPerson,
  contactNumber: r.contactNumber,
  email: r.email,
});

const safeId = (key: string) => key.replace(/[^a-z0-9]+/g, "-") || "no-company";

export default function AdminMou() {
  const students = load<Student[]>("ojt_students", []);
  const [mou, setMou] = useState<MouRecord[]>(() => loadMou());
  const [search, setSearch] = useState("");
  // Pick up MOU changes saved elsewhere. Paused while a company card has unsaved details.
  useDataRefresh(() => setMou(loadMou()));
  const [open, setOpen] = useState<string[]>([]); // companies that are expanded
  const [printKey, setPrintKey] = useState<string | null>(null);

  const sectionOf = (st: Student) => st.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [view, setViewPick] = useSection([ALL, ...sections], ALL);
  useStudentFocus((id) => {
    const st = students.find((student) => student.id === id);
    if (!st) return;
    // Stay on a real section so the shared section choice stays valid on every page.
    setViewPick(sectionOf(st));
    setSearch(st.studentNo.trim() || st.name);
    setOpen([companyKey(st.company)]);
  });

  function persist(next: MouRecord[]) {
    save(MOU_KEY, next);
    setMou(next);
  }

  /** Creates or updates the one record for a company. Returns the list before the change (for Undo). */
  function writeCompany(key: string, patch: Partial<MouRecord>) {
    const before = mou;
    const previous = mouRecord(mou, key);
    const next: MouRecord = {
      ...previous,
      updatedOn: previous.updatedOn || todayISO(),
      ...patch,
      companyKey: key,
    };
    persist([...mou.filter((m) => m.companyKey !== key), next]);
    return before;
  }

  function saveDetails(g: Group, fields: ContactFields) {
    const before = writeCompany(g.key, fields);
    toast(`${g.name}: company details saved.`, "success", {
      label: "Undo",
      run: () => persist(before),
    });
  }

  function setStatus(g: Group, status: MouStatus, fields: ContactFields) {
    const previous = mouRecord(mou, g.key);
    const before = writeCompany(g.key, {
      ...fields,
      status,
      // Moving to a different step starts a new date; saving the same step keeps it.
      updatedOn: previous.status === status && previous.updatedOn ? previous.updatedOn : todayISO(),
    });
    toast(`${g.name}: ${status}.`, "success", {
      label: "Undo",
      run: () => persist(before),
    });
  }

  /**
   * Renames a company on every intern, or merges it into an existing company when the
   * new name matches one. This is how a duplicate company card is removed: open the
   * extra card and merge it into the name that should be kept.
   */
  function renameCompany(g: Group, rawName: string) {
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name) {
      toast("Please type a company name.", "error");
      return;
    }
    const newKey = companyKey(name);
    const sameKey = newKey === g.key;
    const beforeStudents = students;
    const beforeMou = mou;

    const nextStudents = students.map((st) =>
      companyKey(st.company) === g.key ? { ...st, company: name } : st
    );
    const moved = nextStudents.filter((st, i) => st.company !== beforeStudents[i].company).length;
    if (moved === 0 && sameKey) return;

    save("ojt_students", nextStudents);

    if (!sameKey) {
      // Keep the target company's MOU record when it already exists; fill its blanks
      // from the old record, then drop the old one.
      const oldRec = mou.find((m) => m.companyKey === g.key);
      const target = mou.find((m) => m.companyKey === newKey);
      let nextMou = mou.filter((m) => m.companyKey !== g.key);
      if (oldRec && target) {
        nextMou = nextMou.map((m) =>
          m.companyKey === newKey
            ? {
                ...m,
                address: m.address || oldRec.address,
                contactPerson: m.contactPerson || oldRec.contactPerson,
                contactNumber: m.contactNumber || oldRec.contactNumber,
                email: m.email || oldRec.email,
              }
            : m
        );
      } else if (oldRec) {
        nextMou = [...nextMou, { ...oldRec, companyKey: newKey }];
      }
      persist(nextMou);
    } else {
      // Same company, only the spelling/capitalization changed.
      persist([...mou]);
    }

    toast(
      sameKey
        ? `${name}: name updated for ${moved} intern${moved === 1 ? "" : "s"}.`
        : `${moved} intern${moved === 1 ? "" : "s"} moved to ${name}.`,
      "success",
      {
        label: "Undo",
        run: () => {
          save("ojt_students", beforeStudents);
          persist(beforeMou);
        },
      }
    );
  }

  /**
   * Prints one consolidated MOU for the company. flushSync makes sure the print layout
   * is already on the page before the browser opens the print dialog.
   */
  function printCompany(g: Group) {
    flushSync(() => setPrintKey(g.key));
    window.print();
    setPrintKey(null);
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
    // A blank company is the "No company" bucket, with the same empty key the student page uses.
    const key = companyKey(st.company);
    const name = st.company?.trim() || NO_COMPANY;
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

  const statusOf = (key: string) => mouRecord(mou, key).status;
  const count = (s: MouStatus) => groups.filter((g) => statusOf(g.key) === s).length;
  // Every company spelling used by any intern, for the rename/merge suggestions.
  const companyNames = [...new Set(students.map((st) => st.company?.trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b)
  );
  const isOpen = (key: string) => Boolean(q) || open.includes(key);
  const toggle = (key: string) =>
    setOpen(open.includes(key) ? open.filter((k) => k !== key) : [...open, key]);
  const allOpen = groups.length > 0 && groups.every((g) => open.includes(g.key));

  const printGroup = printKey ? groups.find((g) => g.key === printKey) : undefined;
  const printStudents = printGroup
    ? students
        .filter((st) => companyKey(st.company) === printGroup.key)
        .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name))
    : [];

  return (
    <>
      <div className={printKey ? "card grid-card no-print" : "card grid-card"}>
        <h1>MOU</h1>
        <p className="muted">
          One MOU per company, shared by every intern there. Open a company to update its address and
          contact details, set the signature/notarization status, and print the consolidated MOU. If
          the same company appears twice, open the extra card and merge it into the one to keep.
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
              const record = mouRecord(mou, g.key);
              return (
                <CompanyCard
                  // A saved change (save, status, undo, rename) remounts the card, so its form
                  // always starts from what the server now has.
                  key={`${g.key}\u0000${g.name}\u0000${JSON.stringify(record)}`}
                  group={g}
                  record={record}
                  expanded={isOpen(g.key)}
                  showSection={view === ALL}
                  onToggle={() => toggle(g.key)}
                  onSave={(fields) => saveDetails(g, fields)}
                  onStatus={(status, fields) => setStatus(g, status, fields)}
                  onPrint={() => printCompany(g)}
                  onRename={(name) => renameCompany(g, name)}
                  companyNames={companyNames}
                />
              );
            })}
          </ul>
        )}
      </div>

      {printKey && printGroup && (
        <CompanyMouPrint
          group={printGroup}
          record={mouRecord(mou, printKey)}
          students={printStudents}
        />
      )}
    </>
  );
}

function CompanyCard({
  group,
  record,
  expanded,
  showSection,
  companyNames,
  onToggle,
  onSave,
  onStatus,
  onPrint,
  onRename,
}: {
  group: Group;
  record: MouRecord;
  expanded: boolean;
  showSection: boolean;
  companyNames: string[];
  onToggle: () => void;
  onSave: (fields: ContactFields) => void;
  onStatus: (status: MouStatus, fields: ContactFields) => void;
  onPrint: () => void;
  onRename: (name: string) => void;
}) {
  const [fields, setFields] = useState<ContactFields>(() => fieldsOf(record));
  const [name, setName] = useState(group.key ? group.name : "");
  const [dirty, setDirty] = useState(false);
  const [nameDirty, setNameDirty] = useState(false);
  useDirty(`mou-${group.key}`, dirty || nameDirty);
  const bodyId = `mou-co-${safeId(group.key)}`;
  const radioName = `mou-company-${safeId(group.key)}`;
  const current = MOU_STATUSES.indexOf(record.status);

  function change(name: keyof ContactFields, value: string) {
    setFields((f) => ({ ...f, [name]: value }));
    setDirty(true);
  }

  function changeName(value: string) {
    setName(value);
    setNameDirty(true);
  }

  function save() {
    onSave(fields);
    setDirty(false);
  }

  function choose(status: MouStatus) {
    onStatus(status, fields);
    setDirty(false);
  }

  const trimmed = name.trim().replace(/\s+/g, " ");
  const targetKey = companyKey(trimmed);
  const match = companyNames.find((n) => companyKey(n) === targetKey);
  const merging = Boolean(match) && targetKey !== group.key;
  const changed = trimmed !== "" && (targetKey !== group.key || trimmed !== group.name);
  const renameLabel = merging ? `Merge into ${match}` : "Rename company";

  function rename() {
    if (!changed) return;
    if (merging && match) {
      const n = group.all.length;
      const ok = window.confirm(
        `Merge ${group.name === NO_COMPANY ? "the interns with no company" : group.name} into ${match}?\n\n` +
          `${n} intern${n === 1 ? "" : "s"} will move to ${match} and this card will disappear.`
      );
      if (!ok) return;
    }
    onRename(trimmed);
    setNameDirty(false);
  }

  return (
    <li className="mou-co">
      <button
        type="button"
        className="mou-co-head"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={onToggle}
      >
        <span className="mou-co-caret" aria-hidden="true">
          {expanded ? "▾" : "▸"}
        </span>
        <span className="mou-co-name">{group.name}</span>
        <span className="mou-co-count">
          {group.all.length} intern{group.all.length === 1 ? "" : "s"}
        </span>
        <span className="mou-co-chips">
          <span className={mouChip(record.status)}>{record.status}</span>
        </span>
      </button>

      {expanded && (
        <div className="mou-co-body" id={bodyId}>
          <div className="mou-co-grid">
            <section className="mou-panel">
              <div className="mou-panel-head">
                <h3>Company details</h3>
                <button type="button" className="btn-secondary" onClick={save} disabled={!dirty}>
                  Save details
                </button>
              </div>
              <div className="mou-fields">
                <div className="mou-field">
                  <label htmlFor={`mou-name-${safeId(group.key)}`}>Company name</label>
                  <div className="mou-name-row">
                    <input
                      id={`mou-name-${safeId(group.key)}`}
                      className="input"
                      list={`mou-names-${safeId(group.key)}`}
                      value={name}
                      onChange={(e) => changeName(e.target.value)}
                      placeholder={
                        group.key ? "Company name" : "Type a company name to assign these interns"
                      }
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={rename}
                      disabled={!changed}
                    >
                      {renameLabel}
                    </button>
                  </div>
                  <datalist id={`mou-names-${safeId(group.key)}`}>
                    {companyNames.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                  {merging && (
                    <span className="mou-name-hint">
                      Merging moves these {group.all.length} intern
                      {group.all.length === 1 ? "" : "s"} into {match} and removes this extra card.
                    </span>
                  )}
                  {!merging && changed && (
                    <span className="mou-name-hint">
                      This renames the company on every intern shown here.
                    </span>
                  )}
                </div>
                <label className="mou-field">
                  <span>Address</span>
                  <textarea
                    className="input"
                    rows={2}
                    value={fields.address}
                    onChange={(e) => change("address", e.target.value)}
                    placeholder="Street, city, province"
                  />
                </label>
                <label className="mou-field">
                  <span>Contact person</span>
                  <input
                    className="input"
                    value={fields.contactPerson}
                    onChange={(e) => change("contactPerson", e.target.value)}
                    placeholder="Full name"
                  />
                </label>
                <label className="mou-field">
                  <span>Contact number</span>
                  <input
                    className="input"
                    type="tel"
                    value={fields.contactNumber}
                    onChange={(e) => change("contactNumber", e.target.value)}
                    placeholder="Phone number"
                  />
                </label>
                <label className="mou-field">
                  <span>Email</span>
                  <input
                    className="input"
                    type="email"
                    value={fields.email}
                    onChange={(e) => change("email", e.target.value)}
                    placeholder="company@example.com"
                  />
                </label>
              </div>
            </section>

            <section className="mou-panel">
              <div className="mou-panel-head">
                <h3>MOU status</h3>
                <span className={mouChip(record.status)}>{record.status}</span>
              </div>
              <div className="mou-circles">
                {MOU_STATUSES.map((s, i) => {
                  const on = i === current;
                  const done = i < current;
                  return (
                    <label
                      key={s}
                      className={`mou-circle with-text${on ? ` is-on mou-on-${i}` : done ? " is-done" : ""}`}
                    >
                      <input
                        type="radio"
                        name={radioName}
                        checked={on}
                        onChange={() => choose(s)}
                        aria-label={s}
                      />
                      <span className="mou-dot" aria-hidden="true">
                        {on || done ? "✓" : ""}
                      </span>
                      <span>{s}</span>
                    </label>
                  );
                })}
              </div>
              <p className="muted">
                Last updated: {record.updatedOn ? formatDate(record.updatedOn) : "—"}
              </p>
              <p className="muted">Every intern at this company shares this status.</p>
              <div className="mou-panel-actions no-print">
                <button type="button" className="btn-secondary" onClick={onPrint}>
                  Print MOU for this company
                </button>
              </div>
            </section>
          </div>

          <h3 className="mou-interns-title">Interns ({group.all.length})</h3>
          <div className="table-scroll">
            <table className="records-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Student No.</th>
                  {showSection && <th>Section</th>}
                  <th>Company MOU</th>
                </tr>
              </thead>
              <tbody>
                {group.shown.map((st) => (
                  <tr key={st.id}>
                    <td>{st.name}</td>
                    <td>{st.studentNo}</td>
                    {showSection && <td>{sectionOfStudent(st)}</td>}
                    <td>
                      <span className={mouChip(record.status)}>{record.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="record-cards">
            {group.shown.map((st) => (
              <li className="record-card" key={st.id}>
                <div className="record-card-top">
                  <strong>{st.name}</strong>
                  <span className={mouChip(record.status)}>{record.status}</span>
                </div>
                <div className="record-meta">
                  {st.studentNo}
                  {showSection && <> &middot; {sectionOfStudent(st)}</>}
                </div>
                {record.updatedOn && <div className="record-meta">Updated {formatDate(record.updatedOn)}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

const sectionOfStudent = (st: Student) => st.section?.trim() || NO_SECTION;

/** The printable consolidated MOU: company details + every intern at that company. */
function CompanyMouPrint({
  group,
  record,
  students,
}: {
  group: Group;
  record: MouRecord;
  students: Student[];
}) {
  const details: [string, string][] = [
    ["Company", group.name],
    ["Address", record.address],
    ["Contact person", record.contactPerson],
    ["Contact number", record.contactNumber],
    ["Email", record.email],
    ["MOU status", record.status],
    ["Last updated", record.updatedOn ? formatDate(record.updatedOn) : ""],
  ].filter((row): row is [string, string] => Boolean(row[1]));

  return (
    <div className="mou-print-doc">
      <PrintHeader title="Memorandum of Understanding" subtitle={`Consolidated company MOU | Printed ${formatDate(todayISO())}`} />

      <div className="mou-print-meta">
        {details.map(([label, value]) => (
          <div key={label}>
            <strong>{label}:</strong> {value}
          </div>
        ))}
      </div>

      <table className="mou-print-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Name</th>
            <th>Student No.</th>
            <th>Section</th>
            <th>Signature</th>
          </tr>
        </thead>
        <tbody>
          {students.map((st, i) => (
            <tr key={st.id}>
              <td>{i + 1}</td>
              <td>{st.name}</td>
              <td>{st.studentNo}</td>
              <td>{st.section?.trim() || "—"}</td>
              <td className="mou-print-blank" />
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mou-print-note">
        This Memorandum of Understanding covers the {students.length} intern
        {students.length === 1 ? "" : "s"} listed above and applies to all interns assigned to{" "}
        {group.name}.
      </p>

      <div className="mou-print-sign">
        <div>Company Representative</div>
        <div>OJT Coordinator</div>
      </div>
    </div>
  );
}
