import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { load, save, formatDate } from "../../lib/storage";
import type { Student } from "../../lib/storage";
import { getCurrentAccount } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { toast } from "../../lib/toast";
import { parseTypedDate } from "../../lib/dateInput";
import { useDataRefresh } from "../../lib/useDataVersion";
import { useDirty } from "../../lib/useDirty";
import PrintHeader from "../../components/PrintHeader";
import PrintableForm from "../../components/PrintableForm";
import ConfirmDialog from "../../components/ConfirmDialog";
import { APP_KEY, CIVIL_STATUS, blankApplication, blankWork, mergeApplication } from "../../lib/application";
import type { Application, Contact, Person, School, WorkRow } from "../../lib/application";
import "./StudentApplication.css";

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={wide ? "af-wide" : undefined}>
      {label}
      {children}
    </label>
  );
}

/** A date the student types by hand (no calendar picker). Saved as YYYY-MM-DD. */
function DateField({
  label,
  value,
  example,
  onChange,
  onTyping,
  onInvalid,
}: {
  label: string;
  value: string;
  example: string;
  onChange: (iso: string) => void;
  onTyping: () => void;
  onInvalid: (bad: boolean) => void;
}) {
  const [text, setText] = useState(value ? formatDate(value) : "");
  const [bad, setBad] = useState(false);

  function finish() {
    const t = text.trim();
    const iso = t ? parseTypedDate(t) : "";
    if (t && !iso) {
      setBad(true);
      onInvalid(true);
      return;
    }
    onChange(iso);
    setText(iso ? formatDate(iso) : "");
    setBad(false);
    onInvalid(false);
  }

  return (
    <Field label={label}>
      <input
        type="text"
        placeholder={`e.g. ${example}`}
        value={text}
        aria-invalid={bad}
        onChange={(e) => {
          setText(e.target.value);
          onTyping();
        }}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish();
        }}
      />
      {bad && <span className="af-date-error">Can't read this date. Try {example}.</span>}
    </Field>
  );
}

const PHOTO_SIZE = 300; // px, square. Uploaded to the private Storage bucket, not kept in the form.
const PHOTO_BUCKET = "application-photos";

/** Centre-crops any picture to a square and shrinks it to a small JPEG (data URL). */
function squarePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = PHOTO_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("no canvas"));
        return;
      }
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
      ctx.drawImage(
        img,
        (img.naturalWidth - side) / 2,
        (img.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        PHOTO_SIZE,
        PHOTO_SIZE
      );
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("bad image"));
    };
    img.src = url;
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "image/jpeg";
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Uploads the cropped JPEG and returns its Storage path plus a fresh signed URL for previewing. */
async function uploadPhoto(studentId: string, dataUrl: string): Promise<{ path: string; url: string }> {
  const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const path = `${studentId}/${id}.jpg`;
  const { error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, dataUrlToBlob(dataUrl), { contentType: "image/jpeg" });
  if (error) throw error;

  const { data, error: signError } = await supabase.storage
    .from(PHOTO_BUCKET)
    .createSignedUrl(path, 60 * 60 * 24 * 7);
  if (signError || !data) throw signError ?? new Error("no signed URL");
  return { path, url: data.signedUrl };
}

function deletePhoto(path: string) {
  if (!path) return;
  // Best effort: an old photo left behind is harmless.
  void supabase.storage.from(PHOTO_BUCKET).remove([path]);
}

export default function StudentApplication() {
  const studentId = getCurrentAccount()?.studentId ?? "";
  const student = load<Student[]>("ojt_students", []).find((s) => s.id === studentId);

  /** The last SAVED form (or a blank one if nothing was saved yet). */
  function loadSaved(): Application {
    const all = load<Application[]>(APP_KEY, []);
    return mergeApplication(
      blankApplication(studentId, student?.name ?? ""),
      all.find((a) => a.studentId === studentId)
    );
  }

  const [form, setForm] = useState<Application>(loadSaved);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removedPhoto, setRemovedPhoto] = useState(""); // stored photo hidden until Save
  const [askCancel, setAskCancel] = useState(false);
  // Changing this remounts the fields, so the typed-date boxes show the restored values too.
  const [resetKey, setResetKey] = useState(0);
  const photoRef = useRef<HTMLInputElement>(null);

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("Please choose a picture (JPG or PNG).", "error");
      return;
    }
    try {
      change({ photo: await squarePhoto(file) });
    } catch {
      toast("Could not read that picture. Try a JPG or PNG.", "error");
    }
  }
  // Date fields whose text could not be read (they block Save until fixed)
  const [badDates, setBadDates] = useState<Record<string, boolean>>({});
  const flagDate = (name: string) => (bad: boolean) =>
    setBadDates((b) => (b[name] === bad ? b : { ...b, [name]: bad }));

  // Pick up a form saved on another device. Paused while this one has unsaved typing.
  useDirty("student-application", dirty);
  useDataRefresh(() => {
    if (dirty) return;
    setForm(loadSaved());
    setBadDates({});
    setRemovedPhoto("");
    setResetKey((k) => k + 1);
  });

  // Warn before closing the tab with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(patch: Partial<Application>) {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  }

  const person = (key: "father" | "mother" | "spouse", label: string) => {
    const p: Person = form[key];
    return (
      <>
        <Field label={`${label}'s Name`}>
          <input value={p.name} onChange={(e) => change({ [key]: { ...p, name: e.target.value } })} />
        </Field>
        <Field label="Occupation">
          <input
            value={p.occupation}
            onChange={(e) => change({ [key]: { ...p, occupation: e.target.value } })}
          />
        </Field>
      </>
    );
  };

  const schoolBlock = (
    key: "elementary" | "highSchool" | "college" | "otherTraining",
    title: string,
    withCourse: boolean
  ) => {
    const s: School = form[key];
    const set = (patch: Partial<School>) => change({ [key]: { ...s, ...patch } });
    return (
      <div className="af-block">
        <h3>{title}</h3>
        <div className="af-grid">
          <Field label="School">
            <input value={s.school} onChange={(e) => set({ school: e.target.value })} />
          </Field>
          {withCourse && (
            <Field label="Degree / Course">
              <input value={s.course} onChange={(e) => set({ course: e.target.value })} />
            </Field>
          )}
          <Field label="Year Graduated">
            <input value={s.year} inputMode="numeric" onChange={(e) => set({ year: e.target.value })} />
          </Field>
        </div>
      </div>
    );
  };

  function setWork(i: number, patch: Partial<WorkRow>) {
    change({ work: form.work.map((w, j) => (j === i ? { ...w, ...patch } : w)) });
  }
  function setRef(i: number, patch: Partial<Contact>) {
    change({ references: form.references.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  }

  /** Throws away everything typed since the last Save. Nothing saved is deleted. */
  function discardChanges() {
    setForm(loadSaved());
    setBadDates({});
    setDirty(false);
    setRemovedPhoto("");
    setAskCancel(false);
    setResetKey((k) => k + 1);
    toast("Changes discarded.");
  }

  async function saveForm() {
    if (Object.values(badDates).some(Boolean)) {
      toast("Please fix the date fields marked in red first.", "error");
      return;
    }
    if (saving) return;
    setSaving(true);

    const all = load<Application[]>(APP_KEY, []).filter((a) => a.studentId !== studentId);
    let next: Application = { ...form, studentId, updatedAt: new Date().toISOString() };
    let oldPhoto = form.photoPath || removedPhoto; // deleted only after the save succeeds

    // A new picture is still a local data URL: upload it first, then save only its path.
    if (next.photo.startsWith("data:")) {
      try {
        const uploaded = await uploadPhoto(studentId, next.photo);
        next = { ...next, photo: uploaded.url, photoPath: uploaded.path };
      } catch {
        setSaving(false);
        toast("Could not upload the photo. Check your internet and try again.", "error");
        return;
      }
    }

    try {
      save(APP_KEY, [...all, next]);
    } catch {
      setSaving(false);
      toast("Could not save the application form. Please try again.", "error");
      return;
    }

    if (oldPhoto && oldPhoto !== next.photoPath) deletePhoto(oldPhoto);
    setRemovedPhoto("");
    setForm(next);
    setDirty(false);
    setSaving(false);
    toast("Application form saved.");
  }

  const saved = form.updatedAt
    ? `Last saved ${new Date(form.updatedAt).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })}`
    : "Not saved yet";

  return (
    <div className="card">
      <PrintHeader title="Intern Application Form" photo={form.photo} />
      <div className="no-print" key={resetKey}>
      <h1>Application Form</h1>
      <p className="af-intro no-print">
        Fill in your details and press Save. You can come back and edit it anytime.
      </p>

      <section className="af-section">
        <h2>2x2 Photo</h2>
        <div className="af-photo">
          <div className="af-photo-box">
            {form.photo ? <img src={form.photo} alt="Your 2x2 photo" /> : <span>No photo yet</span>}
          </div>
          <div className="af-photo-side">
            <p className="af-hint">
              Upload a formal 2x2 picture (plain background, facing the camera). It is cropped to a
              square and printed at the top right of your form.
            </p>
            <input ref={photoRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
            <div className="af-photo-buttons">
              <button type="button" className="btn-secondary" onClick={() => photoRef.current?.click()}>
                {form.photo ? "Change photo" : "Upload photo"}
              </button>
              {form.photo && (
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => {
                    setRemovedPhoto(form.photoPath || removedPhoto);
                    change({ photo: "", photoPath: "" });
                  }}
                >
                  Remove
                </button>
              )}
            </div>
            {!form.photo && <span className="af-date-error">A 2x2 photo is required.</span>}
          </div>
        </div>
      </section>

      <section className="af-section">
        <h2>Personal Information</h2>
        <div className="af-grid">
          <Field label="Full Name" wide>
            <input value={form.fullName} onChange={(e) => change({ fullName: e.target.value })} />
          </Field>
          <DateField
            label="Date of Birth"
            example="Mar 5, 2003 or 03/05/2003"
            value={form.dob}
            onChange={(iso) => change({ dob: iso })}
            onTyping={() => setDirty(true)}
            onInvalid={flagDate("dob")}
          />
          <Field label="Civil Status" wide>
            <div className="af-radios">
              {CIVIL_STATUS.map((c) => (
                <label key={c}>
                  <input
                    type="radio"
                    name="civil-status"
                    checked={form.civilStatus === c}
                    onChange={() => change({ civilStatus: c })}
                  />
                  {c}
                </label>
              ))}
              {form.civilStatus === "Others" && (
                <input
                  className="af-other"
                  placeholder="Please specify"
                  value={form.civilOther}
                  onChange={(e) => change({ civilOther: e.target.value })}
                />
              )}
            </div>
          </Field>
          <Field label="Address" wide>
            <input value={form.address} onChange={(e) => change({ address: e.target.value })} />
          </Field>
          <Field label="Contact Number">
            <input
              type="tel"
              value={form.contactNo}
              onChange={(e) => change({ contactNo: e.target.value })}
            />
          </Field>
          <Field label="Email">
            <input type="email" value={form.email} onChange={(e) => change({ email: e.target.value })} />
          </Field>
          <Field label="SSS No.">
            <input value={form.sss} onChange={(e) => change({ sss: e.target.value })} />
          </Field>
        </div>
      </section>

      <section className="af-section">
        <h2>Family Background</h2>
        <div className="af-grid">
          {person("father", "Father")}
          {person("mother", "Mother")}
          {person("spouse", "Spouse")}
          <Field label="Children (if any)" wide>
            <input value={form.children} onChange={(e) => change({ children: e.target.value })} />
          </Field>
        </div>
      </section>

      <section className="af-section">
        <h2>Educational Background</h2>
        {schoolBlock("elementary", "Elementary", false)}
        {schoolBlock("highSchool", "High School", false)}
        {schoolBlock("college", "College", true)}
        {schoolBlock("otherTraining", "Others (Trainings / Certifications)", true)}
      </section>

      <section className="af-section">
        <h2>Work Experience</h2>
        {form.work.map((w, i) => (
          <div className="af-block" key={i}>
            <div className="af-block-head">
              <h3>Job {i + 1}</h3>
              {form.work.length > 1 && (
                <button
                  type="button"
                  className="btn-link af-remove"
                  onClick={() => change({ work: form.work.filter((_, j) => j !== i) })}
                >
                  Remove
                </button>
              )}
            </div>
            <div className="af-grid">
              <Field label="Company Name">
                <input value={w.company} onChange={(e) => setWork(i, { company: e.target.value })} />
              </Field>
              <Field label="Position">
                <input value={w.position} onChange={(e) => setWork(i, { position: e.target.value })} />
              </Field>
              <Field label="Inclusive Dates">
                <input
                  placeholder="e.g. Jun 2024 - Dec 2024"
                  value={w.dates}
                  onChange={(e) => setWork(i, { dates: e.target.value })}
                />
              </Field>
              <Field label="Reason for Leaving / Remarks">
                <input value={w.remarks} onChange={(e) => setWork(i, { remarks: e.target.value })} />
              </Field>
            </div>
          </div>
        ))}
        <button
          type="button"
          className="btn-secondary af-add"
          onClick={() => change({ work: [...form.work, blankWork()] })}
        >
          + Add another job
        </button>
        <div className="af-grid" style={{ marginTop: 12 }}>
          <Field label="Internship / Practicum">
            <input value={form.internship} onChange={(e) => change({ internship: e.target.value })} />
          </Field>
          <Field label="Hours Completed">
            <input
              inputMode="decimal"
              value={form.hoursCompleted}
              onChange={(e) => change({ hoursCompleted: e.target.value })}
            />
          </Field>
        </div>
      </section>

      <section className="af-section">
        <h2>Skills</h2>
        <div className="af-grid">
          <Field label="Computer Skills" wide>
            <textarea
              rows={2}
              value={form.computerSkills}
              onChange={(e) => change({ computerSkills: e.target.value })}
            />
          </Field>
          <Field label="Other Skills (Languages, Technical, Soft Skills)" wide>
            <textarea
              rows={2}
              value={form.otherSkills}
              onChange={(e) => change({ otherSkills: e.target.value })}
            />
          </Field>
        </div>
      </section>

      <section className="af-section">
        <h2>References</h2>
        {form.references.map((r, i) => (
          <div className="af-block" key={i}>
            <h3>Reference {i + 1}</h3>
            <div className="af-grid">
              <Field label="Name">
                <input value={r.name} onChange={(e) => setRef(i, { name: e.target.value })} />
              </Field>
              <Field label="Contact Number">
                <input type="tel" value={r.contact} onChange={(e) => setRef(i, { contact: e.target.value })} />
              </Field>
              <Field label="Relation">
                <input value={r.relation} onChange={(e) => setRef(i, { relation: e.target.value })} />
              </Field>
            </div>
          </div>
        ))}
      </section>

      <section className="af-section">
        <h2>Emergency Contact</h2>
        <div className="af-grid">
          <Field label="Name">
            <input
              value={form.emergency.name}
              onChange={(e) => change({ emergency: { ...form.emergency, name: e.target.value } })}
            />
          </Field>
          <Field label="Relation">
            <input
              value={form.emergency.relation}
              onChange={(e) => change({ emergency: { ...form.emergency, relation: e.target.value } })}
            />
          </Field>
          <Field label="Contact Number">
            <input
              type="tel"
              value={form.emergency.contact}
              onChange={(e) => change({ emergency: { ...form.emergency, contact: e.target.value } })}
            />
          </Field>
          <Field label="Address">
            <input
              value={form.emergency.address}
              onChange={(e) => change({ emergency: { ...form.emergency, address: e.target.value } })}
            />
          </Field>
        </div>
      </section>

      <section className="af-section">
        <h2>Declaration</h2>
        <p className="af-declaration">
          I hereby certify that the above information is true and correct to the best of my
          knowledge.
        </p>
        <p className="af-sign-note no-print">
          Type your full name here. After printing, sign on the signature line.
        </p>
        <div className="af-sign-line" aria-hidden="true">
          <span>Signature:</span>
        </div>
        <div className="af-grid">
          <Field label="Printed Name">
            <input value={form.signature} onChange={(e) => change({ signature: e.target.value })} />
          </Field>
          <DateField
            label="Date"
            example="Nov 27, 2026 or 11/27/2026"
            value={form.signedOn}
            onChange={(iso) => change({ signedOn: iso })}
            onTyping={() => setDirty(true)}
            onInvalid={flagDate("signedOn")}
          />
        </div>
      </section>

      <div className="af-actions no-print">
        <button type="button" className="btn-add" onClick={saveForm} disabled={saving || (!dirty && !!form.updatedAt)}>
          {saving ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setAskCancel(true)}
          disabled={!dirty}
        >
          Cancel
        </button>
        <button type="button" className="btn-secondary" onClick={() => window.print()}>
          Print
        </button>
        <span className={dirty ? "af-status dirty" : "af-status"}>
          {dirty ? "Unsaved changes" : saved}
        </span>
      </div>
      <div className="af-spacer no-print" aria-hidden="true" />
      </div>
      <PrintableForm form={form} student={student} />
      {askCancel && (
        <ConfirmDialog
          title="Discard your changes?"
          message={
            form.updatedAt
              ? "The form will go back to the last version you saved. What you typed since then will be lost."
              : "You have not saved this form yet, so it will go back to blank. What you typed will be lost."
          }
          confirmLabel="Discard changes"
          cancelLabel="Keep editing"
          danger
          onConfirm={discardChanges}
          onCancel={() => setAskCancel(false)}
        />
      )}
    </div>
  );
}