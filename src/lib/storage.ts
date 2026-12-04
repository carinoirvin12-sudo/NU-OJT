import { isSynced, cacheLoad, cacheSave } from "./db";

export type Role = "admin" | "student";
export type Session = { accountId: string };

export type Account = {
  id: string;
  username: string;
  role: Role;
  studentId?: string;
  salt: string;
  hash: string;
  mustChange: boolean;
};

export type Student = {
  id: string;
  name: string;
  studentNo: string;
  company: string;
  requiredHours: number;
  section?: string; // e.g. ITE401
  order?: number; // position in the Excel sheet (row number)
};

export type DtrRecord = {
  id: string;
  studentId: string;
  periodStart: string; // YYYY-MM-DD, "" for records imported from Excel (no period there)
  periodEnd: string; // YYYY-MM-DD, "" for records imported from Excel
  totalHours: number;
  dateRecorded: string; // YYYY-MM-DD, "" if the Excel had no report date
  weekNo?: number; // 1-based Week column from the Excel import
};

export type WeeklyReport = {
  id: string;
  studentId: string;
  weekNo: number;
  weekStart: string;
  weekEnd: string; // "" when the week was only marked as passed
  accomplishments: string; // "" when the week was only marked as passed
  submittedOn?: string; // YYYY-MM-DD the student passed the weekly report
};

export function load<T>(key: string, fallback: T): T {
  if (isSynced(key)) return cacheLoad(key, fallback); // lives in Supabase
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save<T>(key: string, value: T) {
  if (isSynced(key)) {
    cacheSave(key, value); // lives in Supabase
    return;
  }
  localStorage.setItem(key, JSON.stringify(value));
}

export function computeHours(timeIn: string, timeOut: string): number {
  if (!timeIn || !timeOut) return 0;
  const [h1, m1] = timeIn.split(":").map(Number);
  const [h2, m2] = timeOut.split(":").map(Number);
  const minutes = h2 * 60 + m2 - (h1 * 60 + m1);
  return minutes > 0 ? minutes / 60 : 0;
}

export function getSession(): Session | null {
  return load<Session | null>("ojt_session", null);
}

const ACTIVE_KEY = "ojt_last_active";
let lastActiveHere = 0;

/** Records that the user just did something. Every open tab shares it, so work in one tab keeps the others logged in. */
export function markActive() {
  lastActiveHere = Date.now();
  try {
    localStorage.setItem(ACTIVE_KEY, String(lastActiveHere));
  } catch {
    // Storage is full: this tab still remembers its own activity.
  }
}

/** When the user last did something (ms), or null if it was never recorded. */
export function getLastActive(): number | null {
  let stored = 0;
  try {
    stored = Number(localStorage.getItem(ACTIVE_KEY)) || 0;
  } catch {
    // ignore
  }
  const latest = Math.max(stored, lastActiveHere);
  return latest > 0 ? latest : null;
}

export function setSession(session: Session | null) {
  if (session) {
    save("ojt_session", session);
    markActive(); // logging in counts as activity
  } else {
    localStorage.removeItem("ojt_session");
    localStorage.removeItem(ACTIVE_KEY);
  }
}

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function formatDate(iso: string): string {
  if (!iso) return "—";
  return parseIso(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatPeriod(start: string, end: string): string {
  if (!start || !end) return "—";
  const s = parseIso(start);
  const e = parseIso(end);
  const opts: Intl.DateTimeFormatOptions =
    s.getFullYear() === e.getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" };
  return `${s.toLocaleDateString("en-US", opts)} - ${e.toLocaleDateString("en-US", opts)}`;
}