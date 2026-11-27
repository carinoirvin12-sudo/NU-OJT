import type { ReactNode } from "react";
import type { Application } from "../lib/application";
import { CIVIL_STATUS } from "../lib/application";
import { formatDate } from "../lib/storage";
import "./PrintableForm.css";

type Props = {
  form: Application;
  student?: { studentNo?: string; section?: string; company?: string };
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pf-section">
      <div className="pf-title">{title}</div>
      <table className="pf-table">
        <tbody>{children}</tbody>
      </table>
    </section>
  );
}

const date = (iso: string) => (iso ? formatDate(iso) : "");

/** Print-only layout of the application form: tidy bordered tables, same columns throughout. */
export default function PrintableForm({ form: f, student }: Props) {
  const work = (f.work ?? []).filter((w) => w.company || w.position || w.dates || w.remarks);
  const workRows = work.length > 0 ? work : [{ company: "", position: "", dates: "", remarks: "" }];

  return (
    <div className="pf">
      <Section title="Personal Information">
        {student && (student.studentNo || student.section || student.company) && (
          <>
            <tr>
              <th>Student No.</th>
              <td>{student.studentNo}</td>
              <th>Section</th>
              <td>{student.section}</td>
            </tr>
            <tr>
              <th>Company</th>
              <td colSpan={3}>{student.company}</td>
            </tr>
          </>
        )}
        <tr>
          <th>Full Name</th>
          <td colSpan={3}>{f.fullName}</td>
        </tr>
        <tr>
          <th>Date of Birth</th>
          <td>{date(f.dob)}</td>
          <th>Contact Number</th>
          <td>{f.contactNo}</td>
        </tr>
        <tr>
          <th>Civil Status</th>
          <td colSpan={3} className="pf-checks">
            {CIVIL_STATUS.map((c) => (
              <span key={c}>
                {f.civilStatus === c ? "\u2612" : "\u2610"} {c}
                {c === "Others" && f.civilStatus === "Others" && f.civilOther ? `: ${f.civilOther}` : ""}
              </span>
            ))}
          </td>
        </tr>
        <tr>
          <th>Address</th>
          <td colSpan={3}>{f.address}</td>
        </tr>
        <tr>
          <th>Email</th>
          <td>{f.email}</td>
          <th>SSS No.</th>
          <td>{f.sss}</td>
        </tr>
      </Section>

      <Section title="Family Background">
        <tr>
          <th>Father's Name</th>
          <td>{f.father?.name}</td>
          <th>Occupation</th>
          <td>{f.father?.occupation}</td>
        </tr>
        <tr>
          <th>Mother's Name</th>
          <td>{f.mother?.name}</td>
          <th>Occupation</th>
          <td>{f.mother?.occupation}</td>
        </tr>
        <tr>
          <th>Spouse's Name</th>
          <td>{f.spouse?.name}</td>
          <th>Occupation</th>
          <td>{f.spouse?.occupation}</td>
        </tr>
        <tr>
          <th>Children (if any)</th>
          <td colSpan={3}>{f.children}</td>
        </tr>
      </Section>

      <Section title="Educational Background">
        <tr>
          <th>Level</th>
          <th>School</th>
          <th>Degree / Course</th>
          <th>Year Graduated</th>
        </tr>
        <tr>
          <th>Elementary</th>
          <td>{f.elementary?.school}</td>
          <td>&mdash;</td>
          <td>{f.elementary?.year}</td>
        </tr>
        <tr>
          <th>High School</th>
          <td>{f.highSchool?.school}</td>
          <td>&mdash;</td>
          <td>{f.highSchool?.year}</td>
        </tr>
        <tr>
          <th>College</th>
          <td>{f.college?.school}</td>
          <td>{f.college?.course}</td>
          <td>{f.college?.year}</td>
        </tr>
        <tr>
          <th>Others (Trainings / Certifications)</th>
          <td>{f.otherTraining?.school}</td>
          <td>{f.otherTraining?.course}</td>
          <td>{f.otherTraining?.year}</td>
        </tr>
      </Section>

      <Section title="Work Experience">
        <tr>
          <th>Company Name</th>
          <th>Position</th>
          <th>Inclusive Dates</th>
          <th>Reason for Leaving / Remarks</th>
        </tr>
        {workRows.map((w, i) => (
          <tr key={i}>
            <td>{w.company}</td>
            <td>{w.position}</td>
            <td>{w.dates}</td>
            <td>{w.remarks}</td>
          </tr>
        ))}
        <tr>
          <th>Internship / Practicum</th>
          <td>{f.internship}</td>
          <th>Hours Completed</th>
          <td>{f.hoursCompleted}</td>
        </tr>
      </Section>

      <Section title="Skills">
        <tr>
          <th>Computer Skills</th>
          <td colSpan={3}>{f.computerSkills}</td>
        </tr>
        <tr>
          <th>Other Skills (Languages, Technical, Soft Skills)</th>
          <td colSpan={3}>{f.otherSkills}</td>
        </tr>
      </Section>

      <Section title="References">
        <tr>
          <th>Name</th>
          <th>Contact Number</th>
          <th colSpan={2}>Relation</th>
        </tr>
        {[0, 1, 2].map((i) => (
          <tr key={i}>
            <td>{f.references?.[i]?.name}</td>
            <td>{f.references?.[i]?.contact}</td>
            <td colSpan={2}>{f.references?.[i]?.relation}</td>
          </tr>
        ))}
      </Section>

      <Section title="Emergency Contact">
        <tr>
          <th>Name</th>
          <td>{f.emergency?.name}</td>
          <th>Relation</th>
          <td>{f.emergency?.relation}</td>
        </tr>
        <tr>
          <th>Contact Number</th>
          <td>{f.emergency?.contact}</td>
          <th>Address</th>
          <td>{f.emergency?.address}</td>
        </tr>
      </Section>

      <section className="pf-section">
        <div className="pf-title">Declaration</div>
        <p className="pf-decl">
          I hereby certify that the above information is true and correct to the best of my
          knowledge.
        </p>
        <table className="pf-table">
          <tbody>
            <tr>
              <th>Signature</th>
              <td className="pf-sign" />
              <th>Date</th>
              <td>{date(f.signedOn)}</td>
            </tr>
            <tr>
              <th>Printed Name</th>
              <td colSpan={3}>{f.signature}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}