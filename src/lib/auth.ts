import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { load, save, setSession, markActive } from "./storage";
import type { Account, Role } from "./storage";
import { hydrate, reloadData, clearData, getProfileRows } from "./db";
import type { ProfileRow } from "./db";

const ATTEMPTS_KEY = "ojt_attempts";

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

/* ---------- Supabase session ---------- */

// Usernames are turned into a fake email. Nothing is ever emailed to it.
const EMAIL_DOMAIN = "ojt.invalid";
const emailFor = (username: string) => `${username}@${EMAIL_DOMAIN}`;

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
    if (current) {
      try {
        await hydrate(current.role === "admin"); // download this person's data
      } catch {
        current = null; // could not load: show the login page, where they can try again
      }
    }
  } catch {
    current = null;
  }
})();

// Logged out in another tab (or the session expired): forget the account and the data here too.
supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") {
    current = null;
    clearData();
  }
});

/** Resolves once the saved session (if any) has been checked and its data downloaded. */
export function whenAuthReady(): Promise<void> {
  return ready;
}

export function getCurrentAccount(): Account | null {
  return current;
}

export async function logout() {
  current = null;
  clearData(); // nothing stays in memory on a shared computer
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

  try {
    await hydrate(account.role === "admin"); // download this person's data
  } catch {
    await supabase.auth.signOut();
    return { error: "Could not load your data. Check your internet and try again." };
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
  currentPassword: string,
  next: string
): Promise<string | null> {
  // The current (or admin-given) password must be correct, and only student accounts qualify.
  const { account, error } = await checkCredentials(username, currentPassword, "student");
  if (!account) return error ?? "Invalid username or password.";

  const err = validatePassword(next);
  if (err) {
    await supabase.auth.signOut();
    return err;
  }
  if (next === currentPassword) {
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

/* ---------- admin only: student accounts (done by the admin-accounts Edge Function) ---------- */

/** Logins of the students (the admin sees them all). */
export function getAccounts(): Account[] {
  return getProfileRows().map(toAccount);
}

/** Re-downloads the data, e.g. after the server created or deleted students. */
export async function refreshData() {
  try {
    await reloadData();
  } catch {
    // the next page refresh will fix it
  }
}

async function callAdmin<T>(body: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
  if (getCurrentAccount()?.role !== "admin") return { error: "Only the admin can do this." };
  const { data, error } = await supabase.functions.invoke("admin-accounts", { body });
  if (error) return { error: await functionError(error) };
  return { data: data as T };
}

/** "2023-191275" -> "2023191275" (usernames allow only a-z, 0-9, dot, underscore). */
export function usernameFromStudentNo(studentNo: string): string {
  return studentNo.toLowerCase().replace(/[^a-z0-9._]/g, "");
}

/** The login of a new student. The password is shown only once, so it must be printed or saved right away. */
export type CreatedAccount = {
  studentId: string;
  studentNo: string;
  name: string;
  username: string;
  password: string;
};

export type NewStudent = {
  name: string;
  studentNo: string;
  company: string;
  requiredHours: number;
  section?: string;
  order?: number;
};

export type BulkResult = {
  created: number;
  skipped: { studentNo: string; reason: string }[];
  credentials: CreatedAccount[];
};

const CREATE_CHUNK = 50; // the server accepts at most 50 at a time

export async function createStudentsBulk(
  list: NewStudent[],
  onProgress?: (done: number, total: number) => void
): Promise<BulkResult | string> {
  const credentials: CreatedAccount[] = [];
  const skipped: BulkResult["skipped"] = [];

  for (let i = 0; i < list.length; i += CREATE_CHUNK) {
    const part = list.slice(i, i + CREATE_CHUNK);
    const res = await callAdmin<{ created: CreatedAccount[]; skipped: BulkResult["skipped"] }>({
      action: "create_students",
      students: part.map((s) => ({
        studentNo: s.studentNo,
        name: s.name,
        section: s.section,
        sortOrder: s.order,
        company: s.company,
        requiredHours: s.requiredHours,
      })),
    });
    if (!res.data) {
      if (credentials.length === 0) return res.error ?? "Could not create the accounts.";
      // Some were already created: keep their passwords and report the rest as not done.
      for (const s of list.slice(i)) {
        skipped.push({ studentNo: s.studentNo, reason: res.error ?? "Could not reach the server." });
      }
      break;
    }
    credentials.push(...res.data.created);
    skipped.push(...res.data.skipped);
    onProgress?.(Math.min(i + CREATE_CHUNK, list.length), list.length);
  }

  await refreshData();
  return { created: credentials.length, skipped, credentials };
}

export async function createStudentAccount(
  input: NewStudent
): Promise<{ error?: string; credential?: CreatedAccount }> {
  if (!input.name.trim() || !input.studentNo.trim()) {
    return { error: "Name and student number are required." };
  }
  const res = await createStudentsBulk([input]);
  if (typeof res === "string") return { error: res };
  if (res.credentials[0]) return { credential: res.credentials[0] };
  return { error: res.skipped[0]?.reason ?? "Could not create the account." };
}

export type ResetResult = { studentId: string; username: string; password: string };

/**
 * Sets a new temporary password. With no password given, each student gets a random one.
 * The student must choose their own password on the next login.
 */
export async function resetStudentPasswords(
  studentIds: string[],
  password?: string
): Promise<ResetResult[] | string> {
  if (password) {
    const err = validatePassword(password);
    if (err) return err;
  }
  const res = await callAdmin<{
    credentials: ResetResult[];
    skipped: { studentId: string; reason: string }[];
  }>({ action: "reset_passwords", studentIds, password: password || undefined });
  if (!res.data) return res.error ?? "Could not reset the password.";
  await refreshData();
  if (res.data.credentials.length === 0) {
    return res.data.skipped[0]?.reason ?? "Could not reset the password.";
  }
  return res.data.credentials;
}

const DELETE_CHUNK = 150; // the server accepts at most 150 at a time

/** Deletes the students with their logins, DTR hours, reports, evaluations, MOU and application form. The admin is never touched. */
export async function deleteStudentsBulk(studentIds: string[]): Promise<number | string> {
  let deleted = 0;
  for (let i = 0; i < studentIds.length; i += DELETE_CHUNK) {
    const res = await callAdmin<{ deleted: number }>({
      action: "delete_students",
      studentIds: studentIds.slice(i, i + DELETE_CHUNK),
    });
    if (!res.data) {
      await refreshData();
      return res.error ?? "Could not delete the students.";
    }
    deleted += res.data.deleted;
  }
  await refreshData();
  return deleted;
}