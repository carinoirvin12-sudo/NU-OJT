import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { load, save, setSession, markActive } from "./storage";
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


/* ---------- local student list (moves to Supabase page by page) ---------- */

export function getAccounts(): Account[] {
  return load<Account[]>(ACCOUNTS_KEY, []);
}

function saveAccounts(accounts: Account[]) {
  save(ACCOUNTS_KEY, accounts);
}

/* ---------- Supabase session ---------- */

// Usernames are turned into a fake email. Nothing is ever emailed to it.
const EMAIL_DOMAIN = "ojt.invalid";
const emailFor = (username: string) => `${username}@${EMAIL_DOMAIN}`;

type ProfileRow = {
  id: string;
  role: Role;
  username: string;
  student_id: string | null;
  must_change: boolean;
};

function toAccount(p: ProfileRow): Account {
  // salt and hash are not used with Supabase (the password never leaves Supabase Auth).
  return {
    id: p.id,
    username: p.username,
    role: p.role,
    studentId: p.student_id ?? undefined,
    salt: "",
    hash: "",
    mustChange: p.must_change,
  };
}

async function fetchProfile(userId: string): Promise<Account | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, username, student_id, must_change")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return toAccount(data as ProfileRow);
}

// The page code reads the current account synchronously, so it is kept here after it is loaded once.
let current: Account | null = null;

const ready: Promise<void> = (async () => {
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    current = user ? await fetchProfile(user.id) : null;
  } catch {
    current = null;
  }
})();

// Logged out in another tab (or the session expired): forget the account here too.
supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") current = null;
});

/** Resolves once the saved session (if any) has been checked. */
export function whenAuthReady(): Promise<void> {
  return ready;
}

export function getCurrentAccount(): Account | null {
  return current;
}

export async function logout() {
  current = null;
  setSession(null);
  await supabase.auth.signOut();
}

/** Turns a failed Edge Function call into a readable message. */
async function functionError(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json();
      if (body?.error) return String(body.error);
    } catch {
      // fall through
    }
  }
  return "Could not reach the server. Check your internet and try again.";
}

/* Signs in and checks that the account has the role the login page is for. */
async function checkCredentials(
  username: string,
  password: string,
  role: Role
): Promise<{ account?: Account; error?: string }> {
  const u = username.trim().toLowerCase();
  const locked = checkLock(u);
  if (locked) return { error: locked };

  const { data, error } = await supabase.auth.signInWithPassword({
    email: emailFor(u),
    password,
  });
  if (error || !data.user) {
    // A network problem is not a wrong password.
    if (error && /fetch|network/i.test(error.message)) {
      return { error: "Could not reach the server. Check your internet and try again." };
    }
    recordFailure(u);
    return { error: "Invalid username or password." };
  }

  const account = await fetchProfile(data.user.id);
  if (!account || account.role !== role) {
    await supabase.auth.signOut();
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
  if (account.mustChange) {
    await supabase.auth.signOut();
    return { mustChange: true };
  }

  current = account;
  markActive(); // logging in counts as activity
  return {};
}

/* ---------- first run: the first admin ---------- */

/** True while no admin exists yet, so the login page shows the setup form. */
export async function needsAdminSetup(): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke("bootstrap-admin", {
    body: { action: "status" },
  });
  if (error) return false;
  return data?.needsSetup === true;
}

/* Allowed only while no admin exists yet (the server checks this too). */
export async function createFirstAdmin(username: string, password: string): Promise<string | null> {
  const u = username.trim().toLowerCase();
  const err = validateUsername(u) ?? validatePassword(password);
  if (err) return err;

  const { error } = await supabase.functions.invoke("bootstrap-admin", {
    body: { username: u, password },
  });
  if (error) return functionError(error);

  const result = await login(u, password, "admin");
  return result.error ?? null;
}

/* ---------- student: change own password (no login needed) ---------- */

export async function changeStudentPassword(
  username: string,
  current_: string,
  next: string
): Promise<string | null> {
  // The current (or admin-given) password must be correct, and only student accounts qualify.
  const { account, error } = await checkCredentials(username, current_, "student");
  if (!account) return error ?? "Invalid username or password.";

  const err = validatePassword(next);
  if (err) {
    await supabase.auth.signOut();
    return err;
  }
  if (next === current_) {
    await supabase.auth.signOut();
    return "New password must be different from the current one.";
  }

  const { error: pwErr } = await supabase.auth.updateUser({ password: next });
  if (pwErr) {
    await supabase.auth.signOut();
    return "Could not change the password. Please try again.";
  }
  const { error: flagErr } = await supabase
    .from("profiles")
    .update({ must_change: false })
    .eq("id", account.id);
  await supabase.auth.signOut(); // the student logs in again with the new password
  if (flagErr) return "Password changed, but the account could not be updated. Tell your admin.";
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