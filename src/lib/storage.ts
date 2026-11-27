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
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save<T>(key: string, value: T) {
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

export function setSession(session: Session | null) {
  if (session) save("ojt_session", session);
  else localStorage.removeItem("ojt_session");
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