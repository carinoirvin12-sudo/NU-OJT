/*
 * The data layer. The pages still call load("ojt_students", ...) and save("ojt_students", ...),
 * but for the keys below the data now lives in Supabase:
 *
 *   - After login, everything the person may see is downloaded once into memory (hydrate).
 *   - load() reads from that memory, so pages stay fast and unchanged.
 *   - save() compares the new list with what the server has and sends only the differences.
 *
 * Who may do what is decided by the database rules (RLS), not by this file.
 */
import { supabase } from "./supabase";
import { toast } from "./toast";
import type { Student, DtrRecord, WeeklyReport } from "./storage";
import type { Evaluation } from "./evaluation";
import type { MouRecord } from "./mou";
import type { Application } from "./application";
import { ACT_KEY, ACTIVITY_BUCKET } from "./activities";
import type { ActivityStatus, SchoolActivity } from "./activities";

type Row = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => Number(v) || 0;
const orNull = (v: string | undefined) => (v ? v : null);
const today = () => new Date().toLocaleDateString("en-CA");

const MOU_OK = ["For signature", "Signed and printed", "Notarized"];

type Spec = {
  table: string;
  /** Column that identifies a row. */
  pk: string;
  order: string;
  /** "update-only": changes to existing rows are sent, new and removed rows are not (students are made by the server). */
  mode: "upsert" | "update-only";
  idOf: (item: never) => string;
  toRow: (item: never) => Row | null;
  fromRow: (row: Row) => unknown;
};

// The "never" parameter types let each entry below use its own item type.
function spec<T>(s: {
  table: string;
  pk: string;
  order: string;
  mode: "upsert" | "update-only";
  idOf: (item: T) => string;
  toRow: (item: T) => Row | null;
  fromRow: (row: Row) => T;
}): Spec {
  return s as unknown as Spec;
}

const SPECS: Record<string, Spec> = {
  ojt_students: spec<Student>({
    table: "students",
    pk: "id",
    order: "id",
    mode: "update-only",
    idOf: (s) => s.id,
    toRow: (s) => ({
      id: s.id,
      name: s.name,
      student_no: s.studentNo,
      company: s.company ?? "",
      required_hours: s.requiredHours,
      section: s.section ? s.section : null,
      sort_order: Number.isInteger(s.order) ? s.order : null,
    }),
    fromRow: (r) => ({
      id: str(r.id),
      name: str(r.name),
      studentNo: str(r.student_no),
      company: str(r.company),
      requiredHours: num(r.required_hours),
      section: str(r.section) || undefined,
      order: typeof r.sort_order === "number" ? r.sort_order : undefined,
    }),
  }),

  ojt_dtr_records: spec<DtrRecord>({
    table: "dtr_records",
    pk: "id",
    order: "id",
    mode: "upsert",
    idOf: (d) => d.id,
    toRow: (d) => {
      if (!d.weekNo) return null; // the database needs a week number
      const both = d.periodStart && d.periodEnd;
      return {
        id: d.id,
        student_id: d.studentId,
        week_no: d.weekNo,
        total_hours: d.totalHours,
        date_recorded: orNull(d.dateRecorded),
        period_start: both ? d.periodStart : null,
        period_end: both ? d.periodEnd : null,
      };
    },
    fromRow: (r) => ({
      id: str(r.id),
      studentId: str(r.student_id),
      periodStart: str(r.period_start),
      periodEnd: str(r.period_end),
      totalHours: num(r.total_hours),
      dateRecorded: str(r.date_recorded),
      weekNo: num(r.week_no) || undefined,
    }),
  }),

  ojt_reports: spec<WeeklyReport>({
    table: "weekly_reports",
    pk: "id",
    order: "id",
    mode: "upsert",
    idOf: (w) => w.id,
    toRow: (w) => ({
      id: w.id,
      student_id: w.studentId,
      week_no: w.weekNo,
      submitted_on: orNull(w.submittedOn),
      week_start: orNull(w.weekStart),
      week_end: orNull(w.weekEnd),
      accomplishments: w.accomplishments ?? "",
    }),
    fromRow: (r) => ({
      id: str(r.id),
      studentId: str(r.student_id),
      weekNo: num(r.week_no),
      weekStart: str(r.week_start),
      weekEnd: str(r.week_end),
      accomplishments: str(r.accomplishments),
      submittedOn: str(r.submitted_on) || undefined,
    }),
  }),

  ojt_evaluations: spec<Evaluation>({
    table: "evaluations",
    pk: "id",
    order: "id",
    mode: "upsert",
    idOf: (e) => e.id,
    toRow: (e) => ({
      id: e.id,
      student_id: e.studentId,
      milestone: e.milestone,
      week_no: e.weekNo ?? null,
      evaluated_on: e.evaluatedOn || today(),
    }),
    fromRow: (r) => ({
      id: str(r.id),
      studentId: str(r.student_id),
      milestone: num(r.milestone),
      weekNo: num(r.week_no) || undefined,
      evaluatedOn: str(r.evaluated_on),
    }),
  }),

  ojt_mou: spec<MouRecord>({
    table: "company_mou",
    pk: "company_key",
    order: "company_key",
    mode: "upsert",
    idOf: (m) => m.companyKey,
    toRow: (m) => ({
      company_key: m.companyKey,
      address: m.address ?? "",
      contact_person: m.contactPerson ?? "",
      contact_number: m.contactNumber ?? "",
      contact_email: m.email ?? "",
      status: MOU_OK.includes(m.status) ? m.status : "For signature",
      updated_on: m.updatedOn || today(),
    }),
    fromRow: (r) => ({
      companyKey: str(r.company_key),
      status: str(r.status) as MouRecord["status"],
      updatedOn: str(r.updated_on),
      address: str(r.address),
      contactPerson: str(r.contact_person),
      contactNumber: str(r.contact_number),
      email: str(r.contact_email),
    }),
  }),

  [ACT_KEY]: spec<SchoolActivity>({
    table: "school_activities",
    pk: "id",
    order: "id",
    mode: "upsert",
    idOf: (a) => a.id,
    toRow: (a) => ({
      id: a.id,
      student_id: a.studentId,
      title: a.title,
      activity_date: a.activityDate,
      hours: a.hours,
      proof_path: a.proofPath,
      proof_name: a.proofName ?? "",
      status: a.status,
      reviewed_on: orNull(a.reviewedOn),
      rejection_reason: a.rejectionReason ?? "",
    }),
    fromRow: (r) => ({
      id: str(r.id),
      studentId: str(r.student_id),
      title: str(r.title),
      activityDate: str(r.activity_date),
      hours: num(r.hours),
      proofPath: str(r.proof_path),
      proofName: str(r.proof_name),
      status: str(r.status) as ActivityStatus,
      reviewedOn: str(r.reviewed_on) || undefined,
      rejectionReason: str(r.rejection_reason),
      submittedOn: str(r.created_at).slice(0, 10),
    }),
  }),

  ojt_applications: spec<Application>({
    table: "applications",
    pk: "student_id",
    order: "student_id",
    mode: "upsert",
    idOf: (a) => a.studentId,
    toRow: (a) => {
      const stamp = a.updatedAt ? new Date(a.updatedAt) : null;
      // The photo lives in Storage; only the path is saved. Older forms kept the picture
      // inline as a data URL, so that is preserved until the student re-saves the form.
      const { photo, photoPath, ...rest } = a;
      return {
        student_id: a.studentId,
        data: { ...rest, photo: photo.startsWith("data:") ? photo : "" },
        photo_path: photoPath || null,
        updated_at: stamp && !isNaN(stamp.getTime()) ? stamp.toISOString() : new Date().toISOString(),
      };
    },
    fromRow: (r) => {
      const form = (r.data ?? {}) as Record<string, unknown>;
      return {
        ...form,
        studentId: str(r.student_id),
        photo: typeof form.photo === "string" ? form.photo : "",
        photoPath: str(r.photo_path),
      } as unknown as Application;
    },
  }),
};

/** The one number setting: how many extra week columns the admin added. */
const WEEKS_KEY = "ojt_report_weeks";
const WEEKS_SETTING = "report_weeks";

export type ProfileRow = {
  id: string;
  role: "admin" | "student";
  username: string;
  student_id: string | null;
  must_change: boolean;
};

/* ---------- memory ---------- */

const data = new Map<string, unknown[]>(); // app key -> items
const sent = new Map<string, Map<string, string>>(); // app key -> id -> JSON of the row the server has
let weeks = 0;
let profiles: ProfileRow[] = [];
let lastAdmin = false;

/* ---------- refresh signal ---------- */

let lastHydratedAt = 0;
let dataVersion = 0;
const dataListeners = new Set<() => void>();

/** When the in-memory data was last downloaded from the server. */
export const getLastHydratedAt = () => lastHydratedAt;

/** Bumped after every refresh; pages use it to re-read the new data. */
export const getDataVersion = () => dataVersion;

export function subscribeDataVersion(listener: () => void) {
  dataListeners.add(listener);
  return () => {
    dataListeners.delete(listener);
  };
}

function bumpDataVersion() {
  dataVersion += 1;
  for (const listener of dataListeners) listener();
}

export const isSynced = (key: string) => key === WEEKS_KEY || key in SPECS;

export function cacheLoad<T>(key: string, fallback: T): T {
  if (key === WEEKS_KEY) return weeks as unknown as T;
  const items = data.get(key);
  return items ? (items as unknown as T) : fallback;
}

/** Login accounts of the students (admin only; empty for a student). */
export function getProfileRows(): ProfileRow[] {
  return profiles;
}

/** Forget everything, e.g. when someone logs out of a shared computer. */
export function clearData() {
  data.clear();
  sent.clear();
  weeks = 0;
  profiles = [];
}

/* ---------- download ---------- */

const PAGE = 1000; // the server sends at most 1000 rows per request

async function fetchAll(table: string, order: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data: rows, error } = await supabase
      .from(table)
      .select("*")
      .order(order)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const list = (rows ?? []) as Row[];
    out.push(...list);
    if (list.length < PAGE) break;
  }
  return out;
}

/** Downloads everything the signed-in person may see. Throws if anything fails. */
export async function hydrate(admin: boolean): Promise<void> {
  lastAdmin = admin;
  const keys = Object.keys(SPECS);
  const [settings, profileRows, ...tables] = await Promise.all([
    supabase.from("app_settings").select("key, value"),
    admin ? fetchAll("profiles", "id") : Promise.resolve([] as Row[]),
    ...keys.map((k) => fetchAll(SPECS[k].table, SPECS[k].order)),
  ]);
  if (settings.error) throw settings.error;

  // Swap everything in at once, only after every download worked.
  data.clear();
  sent.clear();
  keys.forEach((k, i) => {
    const s = SPECS[k];
    const items = tables[i].map((r) => s.fromRow(r));
    data.set(k, items);
    const known = new Map<string, string>();
    for (const it of items) {
      const row = s.toRow(it as never);
      if (row) known.set(s.idOf(it as never), JSON.stringify(row));
    }
    sent.set(k, known);
  });
  const w = (settings.data ?? []).find((r) => r.key === WEEKS_SETTING);
  weeks = w ? num(w.value) : 0;
  profiles = profileRows
    .map((r) => r as unknown as ProfileRow)
    .filter((p) => p.role === "student");

  await attachPhotoUrls((data.get("ojt_applications") ?? []) as Application[]);
  await attachProofUrls((data.get(ACT_KEY) ?? []) as SchoolActivity[]);

  lastHydratedAt = Date.now();
  bumpDataVersion();
}

/* ---------- upload ---------- */

let queue: Promise<void> = Promise.resolve();

function enqueue(task: () => Promise<void>) {
  queue = queue.then(task).catch(async (e) => {
    console.error("save failed", e);
    toast("Could not save to the server. Check your internet, then refresh the page.", "error");
    try {
      await hydrate(lastAdmin); // go back to what the server really has
    } catch {
      // still offline: the next refresh will fix it
    }
  });
}

/** Re-downloads everything, after pending saves have finished. */
export async function reloadData(): Promise<void> {
  await queue;
  await hydrate(lastAdmin);
}

const chunks = <T>(list: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/* ---------- photos ---------- */

const PHOTO_BUCKET = "application-photos";
const PHOTO_URL_SECONDS = 60 * 60 * 24 * 7; // a fresh URL is made on every login

/** Fills in `photo` with a signed URL for each application that has a stored photo. */
async function attachPhotoUrls(items: Application[]): Promise<void> {
  const paths = [...new Set(items.map((a) => a.photoPath).filter(Boolean))];
  if (paths.length === 0) return;

  try {
    for (const group of chunks(paths, 100)) {
      const { data: signed, error } = await supabase.storage
        .from(PHOTO_BUCKET)
        .createSignedUrls(group, PHOTO_URL_SECONDS);
      if (error) continue;
      const byPath = new Map(
        (signed ?? []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl])
      );
      for (const a of items) {
        const url = a.photoPath ? byPath.get(a.photoPath) : undefined;
        if (url) a.photo = url;
      }
    }
  } catch {
    // A missing photo URL is not fatal: the form still opens and the picture appears after a refresh.
  }
}

/** Fills in `proof` with a signed URL for each school activity that has a stored file. */
async function attachProofUrls(items: SchoolActivity[]): Promise<void> {
  const paths = [...new Set(items.map((a) => a.proofPath).filter(Boolean))];
  if (paths.length === 0) return;

  try {
    for (const group of chunks(paths, 100)) {
      const { data: signed, error } = await supabase.storage
        .from(ACTIVITY_BUCKET)
        .createSignedUrls(group, PHOTO_URL_SECONDS);
      if (error) continue;
      const byPath = new Map(
        (signed ?? []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl])
      );
      for (const a of items) {
        const url = a.proofPath ? byPath.get(a.proofPath) : undefined;
        if (url) a.proof = url;
      }
    }
  } catch {
    // A missing proof URL is not fatal: the list still opens and links appear after a refresh.
  }
}

async function push(s: Spec, upserts: Row[], removed: string[]) {
  if (s.mode === "update-only") {
    for (const group of chunks(upserts, 10)) {
      const results = await Promise.all(
        group.map((row) => supabase.from(s.table).update(row).eq(s.pk, row[s.pk] as string))
      );
      for (const r of results) if (r.error) throw r.error;
    }
    return;
  }
  for (const group of chunks(upserts, 200)) {
    const { error } = await supabase.from(s.table).upsert(group, { onConflict: s.pk });
    if (error) throw error;
  }
  for (const group of chunks(removed, 100)) {
    const { error } = await supabase.from(s.table).delete().in(s.pk, group);
    if (error) throw error;
  }
}

export function cacheSave(key: string, value: unknown) {
  if (key === WEEKS_KEY) {
    weeks = num(value);
    const v = weeks;
    enqueue(async () => {
      const { error } = await supabase.from("app_settings").upsert({ key: WEEKS_SETTING, value: v }, { onConflict: "key" });
      if (error) throw error;
    });
    return;
  }

  const s = SPECS[key];
  if (!s) return;
  const items = Array.isArray(value) ? (value as unknown[]) : [];
  data.set(key, items);

  const old = sent.get(key) ?? new Map<string, string>();
  const next = new Map<string, string>();
  const upserts: Row[] = [];
  for (const it of items) {
    const row = s.toRow(it as never);
    if (!row) continue;
    const id = s.idOf(it as never);
    const json = JSON.stringify(row);
    next.set(id, json);
    if (old.get(id) !== json) upserts.push(row);
  }
  const removed = [...old.keys()].filter((id) => !next.has(id));
  sent.set(key, next);
  if (upserts.length === 0 && removed.length === 0) return;
  enqueue(() => push(s, upserts, removed));
}