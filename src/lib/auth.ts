import { load, save, getSession, setSession } from "./storage";
import type { Account, Role, Student } from "./storage";

const ACCOUNTS_KEY = "ojt_accounts";
const ATTEMPTS_KEY = "ojt_attempts";
const enc = new TextEncoder();

/* ---------- hashing ---------- */

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array((hex.match(/../g) ?? []).map((h) => parseInt(h, 16)));
}

async function hashPassword(password: string, saltHex?: string) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" },
    key,
    256
  );
  return { salt: toHex(salt), hash: toHex(new Uint8Array(bits)) };
}

async function verifyPassword(password: string, account: Account) {
  const { hash } = await hashPassword(password, account.salt);
  return hash === account.hash;
}

/* ---------- validation ---------- */

export function validateUsername(u: string): string | null {
  if (!/^[a-z0-9._]{3,20}$/.test(u)) {
    return "Username must be 3-20 characters: lowercase letters, numbers, dot or underscore.";
  }
  return null;
}

export function validatePassword(p: string): string | null {
  if (p.length < 8) return "Password must be at least 8 characters.";
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return "Password must have letters and numbers.";
  return null;
}

/* ---------- failed-attempt throttle (browser only) ---------- */

type Attempts = Record<string, { count: number; lockedUntil: number }>;

function checkLock(username: string): string | null {
  const entry = load<Attempts>(ATTEMPTS_KEY, {})[username];
  if (entry && entry.lockedUntil > Date.now()) {
    const secs = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
    return `Too many attempts. Try again in ${secs} seconds.`;
  }
  return null;
}

function recordFailure(username: string) {
  const all = load<Attempts>(ATTEMPTS_KEY, {});
  const count = (all[username]?.count ?? 0) + 1;
  all[username] =
    count >= 5 ? { count: 0, lockedUntil: Date.now() + 30000 } : { count, lockedUntil: 0 };
  save(ATTEMPTS_KEY, all);
}

function clearFailures(username: string) {
  const all = load<Attempts>(ATTEMPTS_KEY, {});
  delete all[username];
  save(ATTEMPTS_KEY, all);
}

/* ---------- accounts and session ---------- */

export function getAccounts(): Account[] {
  return load<Account[]>(ACCOUNTS_KEY, []);
}

function saveAccounts(accounts: Account[]) {
  save(ACCOUNTS_KEY, accounts);
}

export function getCurrentAccount(): Account | null {
  const session = getSession();
  if (!session?.accountId) return null;
  return getAccounts().find((a) => a.id === session.accountId) ?? null;
}

export function logout() {
  setSession(null);
}

/* Verifies username + password for a role. Used by login and change password. */
async function checkCredentials(
  username: string,
  password: string,
  role: Role
): Promise<{ account?: Account; error?: string }> {
  const u = username.trim().toLowerCase();
  const locked = checkLock(u);
  if (locked) return { error: locked };

  const account = getAccounts().find((a) => a.username === u && a.role === role);
  if (!account || !(await verifyPassword(password, account))) {
    recordFailure(u);
    return { error: "Invalid username or password." };
  }
  clearFailures(u);
  return { account };
}

export type LoginResult = { error?: string; mustChange?: boolean };

export async function login(username: string, password: string, role: Role): Promise<LoginResult> {
  const { account, error } = await checkCredentials(username, password, role);
  if (!account) return { error };

  // Temporary password from the admin: no session until a new password is set.
  if (account.mustChange) return { mustChange: true };

  setSession({ accountId: account.id });
  return {};
}

/* First-run only: allowed while no admin exists yet. */
export async function createFirstAdmin(username: string, password: string): Promise<string | null> {
  if (getAccounts().some((a) => a.role === "admin")) return "An admin already exists.";
  const u = username.trim().toLowerCase();
  const err = validateUsername(u) ?? validatePassword(password);
  if (err) return err;

  const { salt, hash } = await hashPassword(password);
  const account: Account = {
    id: crypto.randomUUID(),
    username: u,
    role: "admin",
    salt,
    hash,
    mustChange: false,
  };
  saveAccounts([...getAccounts(), account]);
  setSession({ accountId: account.id });
  return null;
}

/* ---------- student: change own password (no login needed) ---------- */

export async function changeStudentPassword(
  username: string,
  current: string,
  next: string
): Promise<string | null> {
  // The current (or admin-given) password must be correct, and only student accounts qualify.
  const { account, error } = await checkCredentials(username, current, "student");
  if (!account) return error ?? "Invalid username or password.";

  const err = validatePassword(next);
  if (err) return err;
  if (next === current) return "New password must be different from the current one.";

  const { salt, hash } = await hashPassword(next);
  saveAccounts(
    getAccounts().map((a) => (a.id === account.id ? { ...a, salt, hash, mustChange: false } : a))
  );
  return null;
}

/* ---------- admin only ---------- */

type NewStudent = {
  name: string;
  studentNo: string;
  company: string;
  requiredHours: number;
  section?: string;
  username: string;
  password: string;
};

export async function createStudentAccount(input: NewStudent): Promise<string | null> {
  if (getCurrentAccount()?.role !== "admin") return "Only the admin can create student accounts.";

  const name = input.name.trim();
  const studentNo = input.studentNo.trim();
  const username = input.username.trim().toLowerCase();
  if (!name || !studentNo) return "Name and student number are required.";

  const err = validateUsername(username) ?? validatePassword(input.password);
  if (err) return err;

  const accounts = getAccounts();
  if (accounts.some((a) => a.username === username)) return "Username is already taken.";
  const students = load<Student[]>("ojt_students", []);
  if (students.some((s) => s.studentNo === studentNo)) return "Student number already exists.";

  const studentId = crypto.randomUUID();
  const { salt, hash } = await hashPassword(input.password);

  save("ojt_students", [
    ...students,
    {
      id: studentId,
      name,
      studentNo,
      company: input.company.trim(),
      requiredHours: input.requiredHours,
      section: input.section?.trim() || undefined,
    },
  ]);
  saveAccounts([
    ...accounts,
    { id: crypto.randomUUID(), username, role: "student", studentId, salt, hash, mustChange: true },
  ]);
  return null;
}

export async function resetStudentPassword(studentId: string, newPassword: string): Promise<string | null> {
  if (getCurrentAccount()?.role !== "admin") return "Only the admin can reset passwords.";
  const err = validatePassword(newPassword);
  if (err) return err;

  const accounts = getAccounts();
  if (!accounts.some((a) => a.studentId === studentId)) return "This student has no account.";

  const { salt, hash } = await hashPassword(newPassword);
  saveAccounts(
    accounts.map((a) => (a.studentId === studentId ? { ...a, salt, hash, mustChange: true } : a))
  );
  return null;
}

export function deleteStudentAccount(studentId: string) {
  if (getCurrentAccount()?.role !== "admin") return;
  saveAccounts(getAccounts().filter((a) => a.studentId !== studentId));
}

/* ---------- admin only: create many students at once (Excel import) ---------- */

/** "2023-191275" -> "2023191275" (usernames allow only a-z, 0-9, dot, underscore). */
export function usernameFromStudentNo(studentNo: string): string {
  return studentNo.toLowerCase().replace(/[^a-z0-9._]/g, "");
}

/** Temporary password. The student must change it on first login. */
export function tempPasswordFor(studentNo: string): string {
  return "ojt" + usernameFromStudentNo(studentNo);
}

export type BulkResult = {
  created: number;
  skipped: { studentNo: string; reason: string }[];
};

export async function createStudentsBulk(
  list: { name: string; studentNo: string; company: string; requiredHours: number; section?: string; order?: number }[],
  onProgress?: (done: number, total: number) => void
): Promise<BulkResult | string> {
  if (getCurrentAccount()?.role !== "admin") return "Only the admin can create student accounts.";

  const accounts = getAccounts();
  const students = load<Student[]>("ojt_students", []);
  const takenNos = new Set(students.map((s) => s.studentNo.trim().toLowerCase()));
  const takenNames = new Set(accounts.map((a) => a.username));

  const newStudents: Student[] = [];
  const newAccounts: Account[] = [];
  const skipped: BulkResult["skipped"] = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const studentNo = item.studentNo.trim();
    const name = item.name.trim();
    const username = usernameFromStudentNo(studentNo);
    const password = tempPasswordFor(studentNo);

    if (!studentNo || !name) {
      skipped.push({ studentNo, reason: "Missing name or student number." });
    } else if (takenNos.has(studentNo.toLowerCase())) {
      skipped.push({ studentNo, reason: "Already in the system." });
    } else if (validateUsername(username) || validatePassword(password)) {
      skipped.push({ studentNo, reason: "Student number cannot be used as a username." });
    } else if (takenNames.has(username)) {
      skipped.push({ studentNo, reason: "Username is already taken." });
    } else {
      const studentId = crypto.randomUUID();
      const { salt, hash } = await hashPassword(password);
      newStudents.push({
        id: studentId,
        name,
        studentNo,
        company: item.company.trim(),
        requiredHours: item.requiredHours,
        section: item.section?.trim() || undefined,
        order: item.order,
      });
      newAccounts.push({
        id: crypto.randomUUID(),
        username,
        role: "student",
        studentId,
        salt,
        hash,
        mustChange: true,
      });
      takenNos.add(studentNo.toLowerCase());
      takenNames.add(username);
    }
    onProgress?.(i + 1, list.length);
  }

  // Save once at the end so a failure halfway leaves nothing half-created.
  if (newStudents.length > 0) {
    save("ojt_students", [...students, ...newStudents]);
    saveAccounts([...accounts, ...newAccounts]);
  }
  return { created: newStudents.length, skipped };
}


/* ---------- admin only: credentials sheet ---------- */

export type CredentialRow = {
  studentId: string;
  username: string;
  password: string | null; // known only while the student still has the default password
  state: "default" | "changed" | "custom";
};

/**
 * For printing. A password is only shown if it is still the default (ojt + student number);
 * we can check that without ever storing a readable password.
 */
export async function getCredentials(
  studentIds: string[],
  onProgress?: (done: number, total: number) => void
): Promise<CredentialRow[] | string> {
  if (getCurrentAccount()?.role !== "admin") return "Only the admin can view credentials.";
  const accounts = getAccounts();
  const students = load<Student[]>("ojt_students", []);
  const rows: CredentialRow[] = [];
  for (let i = 0; i < studentIds.length; i++) {
    const acc = accounts.find((a) => a.studentId === studentIds[i]);
    const st = students.find((s) => s.id === studentIds[i]);
    if (acc && st) {
      if (!acc.mustChange) {
        rows.push({ studentId: st.id, username: acc.username, password: null, state: "changed" });
      } else {
        const guess = tempPasswordFor(st.studentNo);
        const isDefault = await verifyPassword(guess, acc);
        rows.push({
          studentId: st.id,
          username: acc.username,
          password: isDefault ? guess : null,
          state: isDefault ? "default" : "custom",
        });
      }
    }
    onProgress?.(i + 1, studentIds.length);
  }
  return rows;
}

/* ---------- admin only: delete many students at once ---------- */

/** Deletes the students, their accounts, DTR records and weekly reports. The admin account is never touched. */
export function deleteStudentsBulk(studentIds: string[]): number | string {
  if (getCurrentAccount()?.role !== "admin") return "Only the admin can delete students.";
  const gone = new Set(studentIds);
  const students = load<Student[]>("ojt_students", []);
  save("ojt_students", students.filter((s) => !gone.has(s.id)));
  saveAccounts(getAccounts().filter((a) => !(a.role === "student" && a.studentId && gone.has(a.studentId))));
  save(
    "ojt_dtr_records",
    load<{ studentId: string }[]>("ojt_dtr_records", []).filter((r) => !gone.has(r.studentId))
  );
  save(
    "ojt_reports",
    load<{ studentId: string }[]>("ojt_reports", []).filter((r) => !gone.has(r.studentId))
  );
  save(
    "ojt_evaluations",
    load<{ studentId: string }[]>("ojt_evaluations", []).filter((r) => !gone.has(r.studentId))
  );
  save(
    "ojt_mou",
    load<{ studentId: string }[]>("ojt_mou", []).filter((r) => !gone.has(r.studentId))
  );
  // Application forms (with their 2x2 photos) must not be left behind either.
  save(
    "ojt_applications",
    load<{ studentId: string }[]>("ojt_applications", []).filter((r) => !gone.has(r.studentId))
  );
  return students.filter((s) => gone.has(s.id)).length;
}