import { useState } from "react";
import type { ReactNode } from "react";
import { load, formatDate } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import { useSection } from "../../lib/useSection";
import { useStudentFocus } from "../../lib/useStudentFocus";
import { useDataVersion } from "../../lib/useDataVersion";
import { APP_KEY } from "../../lib/application";
import type { Application, School } from "../../lib/application";
import PrintHeader from "../../components/PrintHeader";
import PrintableForm from "../../components/PrintableForm";
import "./AdminApplications.css";
import EmptyState from "../../components/EmptyState";

const NO_SECTION = "No section";

function Item({ label, value, wide }: { label: string; value?: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "apv-item apv-wide" : "apv-item"}>
      <dt>{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}

const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export default function AdminApplications() {
  useDataVersion(); // redraw with fresh applications after a background refresh
  const students = load<Student[]>("ojt_students", []);
  const apps = load<Application[]>(APP_KEY, []);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const sectionOf = (st: Student) => st.section?.trim() || NO_SECTION;
  const sections = [...new Set(students.map(sectionOf))].sort((a, b) =>
    a === NO_SECTION ? 1 : b === NO_SECTION ? -1 : a.localeCompare(b)
  );
  const [section, setSectionPick] = useSection(sections);
  useStudentFocus((id) => {
    const st = students.find((student) => student.id === id);
    if (!st) return;
    setSectionPick(sectionOf(st));
    setSearch("");
    setOpenId(id);
    window.scrollTo({ top: 0 });
  });

  const appOf = (id: string) => apps.find((a) => a.studentId === id && a.updatedAt);

  function open(id: string) {
    setOpenId(id);
    window.scrollTo({ top: 0 });
  }

  if (students.length === 0) {
    return (
      <div className="card">
        <h1>Application Forms</h1>
        <EmptyState title="No students yet" hint="Add a student first in the Students tab." />
      </div>
    );
  }

  // ---------- One student's form ----------
  const student = openId ? students.find((s) => s.id === openId) : undefined;
  if (student) {
    const f = appOf(student.id);
    const info = [student.name, student.studentNo, student.section, student.company]
      .filter(Boolean)
      .join(" | ");

    const school = (title: string, s: School, withCourse: boolean) => (
      <div className="apv-block" key={title}>
        <h3>{title}</h3>
        <dl className="apv-grid">
          <Item label="School" value={s.school} />
          {withCourse && <Item label="Degree / Course" value={s.course} />}
          <Item label="Year Graduated" value={s.year} />
        </dl>
      </div>
    );

    return (
      <div className="card">
        <PrintHeader title="Intern Application Form" photo={f?.photo ?? ""} />
        <div className="no-print">
        <button className="btn-secondary apv-back" onClick={() => setOpenId(null)}>
          &larr; Back to list
        </button>
        <div className="apv-head">
          <div>
            <h1 className="no-print">Application Form</h1>
            {info && <p className="student-info">{info}</p>}
            {f && <p className="apv-saved">Last saved {stamp(f.updatedAt)}</p>}
          </div>
          {f?.photo && <img className="apv-photo" src={f.photo} alt={`${student.name} 2x2`} />}
          {f && (
            <div className="apv-actions no-print">
              <button className="btn-add" onClick={() => window.print()}>
                Print
              </button>
            </div>
          )}
        </div>

        {!f ? (
          <p>This student has not filled up the application form yet.</p>
        ) : (
          <>
            <section className="apv-section">
              <h2>Personal Information</h2>
              <dl className="apv-grid">
                <Item label="Full Name" value={f.fullName} wide />
                <Item label="Date of Birth" value={f.dob ? formatDate(f.dob) : ""} />
                <Item
                  label="Civil Status"
                  value={
                    f.civilStatus === "Others"
                      ? `Others${f.civilOther ? `: ${f.civilOther}` : ""}`
                      : f.civilStatus
                  }
                />
                <Item label="Address" value={f.address} wide />
                <Item label="Contact Number" value={f.contactNo} />
                <Item label="Email" value={f.email} />
                <Item label="SSS No." value={f.sss} />
              </dl>
            </section>

            <section className="apv-section">
              <h2>Family Background</h2>
              <dl className="apv-grid">
                <Item label="Father's Name" value={f.father.name} />
                <Item label="Father's Occupation" value={f.father.occupation} />
                <Item label="Mother's Name" value={f.mother.name} />
                <Item label="Mother's Occupation" value={f.mother.occupation} />
                <Item label="Spouse's Name" value={f.spouse.name} />
                <Item label="Spouse's Occupation" value={f.spouse.occupation} />
                <Item label="Children (if any)" value={f.children} wide />
              </dl>
            </section>

            <section className="apv-section">
              <h2>Educational Background</h2>
              {school("Elementary", f.elementary, false)}
              {school("High School", f.highSchool, false)}
              {school("College", f.college, true)}
              {school("Others (Trainings / Certifications)", f.otherTraining, true)}
            </section>

            <section className="apv-section">
              <h2>Work Experience</h2>
              {f.work.filter((w) => w.company || w.position || w.dates || w.remarks).length === 0 && (
                <p className="muted">No work experience listed.</p>
              )}
              {f.work
                .filter((w) => w.company || w.position || w.dates || w.remarks)
                .map((w, i) => (
                  <div className="apv-block" key={i}>
                    <h3>Job {i + 1}</h3>
                    <dl className="apv-grid">
                      <Item label="Company Name" value={w.company} />
                      <Item label="Position" value={w.position} />
                      <Item label="Inclusive Dates" value={w.dates} />
                      <Item label="Reason for Leaving / Remarks" value={w.remarks} />
                    </dl>
                  </div>
                ))}
              <dl className="apv-grid">
                <Item label="Internship / Practicum" value={f.internship} />
                <Item label="Hours Completed" value={f.hoursCompleted} />
              </dl>
            </section>

            <section className="apv-section">
              <h2>Skills</h2>
              <dl className="apv-grid">
                <Item label="Computer Skills" value={f.computerSkills} wide />
                <Item label="Other Skills (Languages, Technical, Soft Skills)" value={f.otherSkills} wide />
              </dl>
            </section>

            <section className="apv-section">
              <h2>References</h2>
              {f.references.map((r, i) => (
                <div className="apv-block" key={i}>
                  <h3>Reference {i + 1}</h3>
                  <dl className="apv-grid">
                    <Item label="Name" value={r.name} />
                    <Item label="Contact Number" value={r.contact} />
                    <Item label="Relation" value={r.relation} />
                  </dl>
                </div>
              ))}
            </section>

            <section className="apv-section">
              <h2>Emergency Contact</h2>
              <dl className="apv-grid">
                <Item label="Name" value={f.emergency.name} />
                <Item label="Relation" value={f.emergency.relation} />
                <Item label="Contact Number" value={f.emergency.contact} />
                <Item label="Address" value={f.emergency.address} />
              </dl>
            </section>

            <section className="apv-section">
              <h2>Declaration</h2>
              <p>
                I hereby certify that the above information is true and correct to the best of my
                knowledge.
              </p>
              <div className="apv-sign" aria-hidden="true">
                <span>Signature:</span>
              </div>
              <dl className="apv-grid">
                <Item label="Printed Name" value={f.signature} />
                <Item label="Date" value={f.signedOn ? formatDate(f.signedOn) : ""} />
              </dl>
            </section>
          </>
        )}
        </div>
        {f && <PrintableForm form={f} student={student} />}
      </div>
    );
  }

  // ---------- List of students, by section ----------
  const q = search.trim().toLowerCase();
  const inSection = students
    .filter((st) => sectionOf(st) === section)
    .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name));
  const rows = inSection.filter(
    (st) => !q || st.name.toLowerCase().includes(q) || st.studentNo.toLowerCase().includes(q)
  );
  const filled = inSection.filter((st) => appOf(st.id)).length;

  const status = (id: string) =>
    appOf(id) ? (
      appOf(id)?.photo ? (
        <span className="chip chip-done">Filled up</span>
      ) : (
        <span className="chip chip-bad">No photo</span>
      )
    ) : (
      <span className="chip apv-none">Not yet</span>
    );

  return (
    <div className="card grid-card">
      <h1>Application Forms</h1>
      <p className="apv-intro">Click a student's name to see their application form.</p>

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
        placeholder="Search name or student no...."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <p className="apv-summary">
        {filled} of {inSection.length} filled up in {section}
      </p>

      {rows.length === 0 ? (
        <p className="muted">No students match your search.</p>
      ) : (
        <>
          <table className="records-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Student No.</th>
                <th>Company</th>
                <th>Status</th>
                <th>Last saved</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((st) => {
                const a = appOf(st.id);
                return (
                  <tr key={st.id} className="apv-row" onClick={() => open(st.id)}>
                    <td>
                      <button className="apv-name">
                        {st.name}
                      </button>
                    </td>
                    <td>{st.studentNo}</td>
                    <td>{st.company || "—"}</td>
                    <td>{status(st.id)}</td>
                    <td>{a ? stamp(a.updatedAt) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <ul className="record-cards">
            {rows.map((st) => {
              const a = appOf(st.id);
              return (
                <li className="record-card apv-row" key={st.id} onClick={() => open(st.id)}>
                  <div className="record-card-top">
                    <button className="apv-name">
                      {st.name}
                    </button>
                    {status(st.id)}
                  </div>
                  <div className="record-meta">{st.studentNo}</div>
                  {a && <div className="record-meta">Last saved {stamp(a.updatedAt)}</div>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}