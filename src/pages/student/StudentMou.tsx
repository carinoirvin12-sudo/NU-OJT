import { load, formatDate } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import { MOU_STATUSES, loadMou, mouOf } from "../../lib/mou";
import { useDataVersion } from "../../lib/useDataVersion";
import "../mou.css";

const NOTE: Record<string, string> = {
  "For signature": "Your MOU is waiting to be signed.",
  "Signed and printed": "Your MOU has been signed and printed. Next step: notarization.",
  Notarized: "Your MOU has been notarized. You are all set.",
};

export default function StudentMou() {
  useDataVersion(); // redraw with fresh company status after a background refresh
  const studentId = getCurrentAccount()?.studentId;
  const student = load<Student[]>("ojt_students", []).find((s) => s.id === studentId);
  const { status, updatedOn } = mouOf(loadMou(), studentId);
  const step = MOU_STATUSES.indexOf(status);
  const info = [student?.name, student?.studentNo, student?.section].filter(Boolean).join(" | ");

  return (
    <div className="card">
      <h1>MOU</h1>
      {info && <p className="student-info">{info}</p>}
      {student?.company && (
        <p className="mou-company">
          <strong>Company:</strong> {student.company}
        </p>
      )}

      <div className={status === "Notarized" ? "hero hero-done" : "hero"}>
        <div className="hero-label">MOU status</div>
        <div className="hero-value">{status}</div>
        <div className="hero-sub">{NOTE[status]}</div>
        {updatedOn && <div className="hero-sub">Updated on {formatDate(updatedOn)}</div>}
      </div>

      <ol className="mou-steps">
        {MOU_STATUSES.map((s, i) => (
          <li
            key={s}
            className={i < step ? "mou-step is-done" : i === step ? "mou-step is-current" : "mou-step"}
          >
            <span className="mou-step-mark">{i < step ? "\u2713" : i === step ? "\u25CF" : "\u25CB"}</span>
            {s}
          </li>
        ))}
      </ol>

      <p className="muted" style={{ marginTop: 16 }}>
        The MOU (Memorandum of Understanding) is the signed agreement between your company and the
        school.
      </p>
    </div>
  );
}