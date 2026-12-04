// admin-accounts: the only place student logins are created, reset, or deleted.
// Every request must come from a signed-in ADMIN. The service key never leaves this function.
import { createClient } from "npm:@supabase/supabase-js@2";

const EMAIL_DOMAIN = "ojt.invalid";
const PHOTO_BUCKET = "application-photos";
const MAX_CREATE = 50;
const MAX_OTHER = 150;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

/** "2023-190436" -> "2023190436" (usernames: a-z, 0-9, dot, underscore). */
const usernameFromNo = (no: string) => no.toLowerCase().replace(/[^a-z0-9._]/g, "");

/** Random password: 10 characters, no look-alikes (0/O, 1/l/I), always letters AND numbers. */
function randomPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const limit = 256 - (256 % chars.length); // avoids a biased pick
  for (;;) {
    let out = "";
    while (out.length < 10) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      for (const b of bytes) {
        if (b < limit && out.length < 10) out += chars[b % chars.length];
      }
    }
    if (/[A-Za-z]/.test(out) && /\d/.test(out)) return out;
  }
}

const validPassword = (p: string) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);

/** Returns the signed-in user only if they are an admin. */
async function requireAdmin(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: prof } = await admin
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  return prof?.role === "admin" ? data.user : null;
}

const ids = (v: unknown, max: number): string[] | null => {
  if (!Array.isArray(v) || v.length === 0 || v.length > max) return null;
  const list = v.map(String);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return list.every((x) => uuid.test(x)) ? list : null;
};

/* ---------- create_students ---------- */

type NewStudent = {
  studentNo: string;
  name: string;
  section?: string;
  sortOrder?: number;
  company?: string;
  requiredHours?: number;
};

async function createStudents(raw: unknown) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CREATE) {
    return json({ error: `Send between 1 and ${MAX_CREATE} students at a time.` }, 400);
  }
  const list = raw as NewStudent[];
  const created: { studentId: string; studentNo: string; name: string; username: string; password: string }[] = [];
  const skipped: { studentNo: string; reason: string }[] = [];

  const nos = list.map((s) => String(s?.studentNo ?? "").trim()).filter(Boolean);
  const { data: existing } = await admin.from("students").select("student_no").in("student_no", nos);
  const taken = new Set((existing ?? []).map((r) => r.student_no.toLowerCase()));
  const usernames = list.map((s) => usernameFromNo(String(s?.studentNo ?? "")));
  const { data: usedNames } = await admin.from("profiles").select("username").in("username", usernames);
  const usedSet = new Set((usedNames ?? []).map((r) => r.username));
  const seen = new Set<string>();

  for (const s of list) {
    const studentNo = String(s?.studentNo ?? "").trim();
    const name = String(s?.name ?? "").trim();
    const username = usernameFromNo(studentNo);
    const requiredHours = Number(s?.requiredHours ?? 0);

    if (!studentNo || !name || studentNo.length > 30 || name.length > 120) {
      skipped.push({ studentNo, reason: "Missing or too long name or student number." });
    } else if (!(requiredHours >= 0 && requiredHours <= 10000)) {
      skipped.push({ studentNo, reason: "Required hours must be between 0 and 10000." });
    } else if (!/^[a-z0-9._]{3,20}$/.test(username)) {
      skipped.push({ studentNo, reason: "Student number cannot be used as a username." });
    } else if (taken.has(studentNo.toLowerCase()) || seen.has(studentNo.toLowerCase())) {
      skipped.push({ studentNo, reason: "Already in the system." });
    } else if (usedSet.has(username)) {
      skipped.push({ studentNo, reason: "Username is already taken." });
    } else {
      seen.add(studentNo.toLowerCase());
      const { data: row, error: sErr } = await admin
        .from("students")
        .insert({
          student_no: studentNo,
          name,
          section: s.section?.trim() || null,
          company: (s.company ?? "").trim(),
          required_hours: requiredHours,
          sort_order: Number.isInteger(s.sortOrder) ? s.sortOrder : null,
        })
        .select("id")
        .single();
      if (sErr || !row) {
        console.error("student insert failed", studentNo, sErr);
        skipped.push({ studentNo, reason: "Could not save the student." });
        continue;
      }

      const password = randomPassword();
      const { data: user, error: uErr } = await admin.auth.admin.createUser({
        email: `${username}@${EMAIL_DOMAIN}`,
        password,
        email_confirm: true,
      });
      if (uErr || !user.user) {
        console.error("createUser failed", studentNo, uErr);
        await admin.from("students").delete().eq("id", row.id);
        skipped.push({ studentNo, reason: "Could not create the login." });
        continue;
      }

      const { error: pErr } = await admin.from("profiles").insert({
        id: user.user.id,
        role: "student",
        username,
        student_id: row.id,
        must_change: true,
      });
      if (pErr) {
        console.error("profile insert failed", studentNo, pErr);
        await admin.auth.admin.deleteUser(user.user.id);
        await admin.from("students").delete().eq("id", row.id);
        skipped.push({ studentNo, reason: "Could not save the profile." });
        continue;
      }
      created.push({ studentId: row.id, studentNo, name, username, password });
    }
  }
  return json({ created, skipped });
}

/* ---------- reset_passwords ---------- */

async function resetPasswords(body: Record<string, unknown>) {
  const studentIds = ids(body.studentIds, MAX_OTHER);
  if (!studentIds) return json({ error: "Invalid student list." }, 400);
  const onlyUnchanged = body.onlyUnchanged === true;

  // An admin may type one temporary password for ONE student. Otherwise each gets a random one.
  const typed = typeof body.password === "string" && body.password ? body.password : "";
  if (typed && studentIds.length !== 1) {
    return json({ error: "A typed password can only be used for one student." }, 400);
  }
  if (typed && !validPassword(typed)) {
    return json({ error: "Password must be at least 8 characters with letters and numbers." }, 400);
  }

  const { data: profs, error } = await admin
    .from("profiles")
    .select("id, username, student_id, must_change")
    .eq("role", "student")
    .in("student_id", studentIds);
  if (error) return json({ error: "Could not load the accounts." }, 500);

  const credentials: { studentId: string; username: string; password: string }[] = [];
  const skipped: { studentId: string; reason: string }[] = [];
  const found = new Set((profs ?? []).map((p) => p.student_id));
  for (const id of studentIds) if (!found.has(id)) skipped.push({ studentId: id, reason: "No account." });

  for (const p of profs ?? []) {
    if (onlyUnchanged && !p.must_change) {
      skipped.push({ studentId: p.student_id, reason: "Already changed by the student." });
      continue;
    }
    const password = typed || randomPassword();
    const { error: upErr } = await admin.auth.admin.updateUserById(p.id, { password });
    if (upErr) {
      console.error("updateUser failed", p.username, upErr);
      skipped.push({ studentId: p.student_id, reason: "Could not reset." });
      continue;
    }
    await admin.from("profiles").update({ must_change: true }).eq("id", p.id);
    credentials.push({ studentId: p.student_id, username: p.username, password });
  }
  return json({ credentials, skipped });
}

/* ---------- delete_students ---------- */

async function deleteStudents(body: Record<string, unknown>) {
  const studentIds = ids(body.studentIds, MAX_OTHER);
  if (!studentIds) return json({ error: "Invalid student list." }, 400);

  // Logins first (their profile rows go with them).
  const { data: profs } = await admin
    .from("profiles")
    .select("id")
    .eq("role", "student")
    .in("student_id", studentIds);
  for (const p of profs ?? []) {
    const { error } = await admin.auth.admin.deleteUser(p.id);
    if (error) console.error("deleteUser failed", p.id, error);
  }

  // 2x2 photos live in a folder named after the student.
  for (const id of studentIds) {
    const { data: files } = await admin.storage.from(PHOTO_BUCKET).list(id);
    if (files && files.length > 0) {
      await admin.storage.from(PHOTO_BUCKET).remove(files.map((f) => `${id}/${f.name}`));
    }
  }

  // Deleting the student removes DTR, reports, evaluations, MOU and the form (cascade).
  const { data: gone, error } = await admin.from("students").delete().in("id", studentIds).select("id");
  if (error) {
    console.error("student delete failed", error);
    return json({ error: "Could not delete the students." }, 500);
  }
  return json({ deleted: (gone ?? []).length });
}

/* ---------- entry ---------- */

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const user = await requireAdmin(req);
    if (!user) return json({ error: "Only the admin can do this." }, 403);

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid request." }, 400);
    }

    switch (body.action) {
      case "create_students":
        return await createStudents(body.students);
      case "reset_passwords":
        return await resetPasswords(body);
      case "delete_students":
        return await deleteStudents(body);
      default:
        return json({ error: "Unknown action." }, 400);
    }
  } catch (e) {
    console.error("admin-accounts error", e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
