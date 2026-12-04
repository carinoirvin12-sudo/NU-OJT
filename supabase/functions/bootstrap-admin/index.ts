// bootstrap-admin: creates the FIRST admin account, and only while no admin exists yet.
// Also answers { action: "status" } so the login page knows whether to show the setup form.
import { createClient } from "npm:@supabase/supabase-js@2";

// Usernames are turned into a fake email address. Nothing is ever emailed to it.
const EMAIL_DOMAIN = "ojt.invalid";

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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  const countAdmins = async () => {
    const { count, error } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin");
    if (error) throw error;
    return count ?? 0;
  };

  try {
    if (body.action === "status") {
      return json({ needsSetup: (await countAdmins()) === 0 });
    }

    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    if (!/^[a-z0-9._]{3,20}$/.test(username)) {
      return json({ error: "Username must be 3-20 characters: letters, numbers, dot or underscore." }, 400);
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return json({ error: "Password must be at least 8 characters with letters and numbers." }, 400);
    }

    if ((await countAdmins()) > 0) return json({ error: "Setup is already done." }, 409);

    const { data: created, error: userErr } = await admin.auth.admin.createUser({
      email: `${username}@${EMAIL_DOMAIN}`,
      password,
      email_confirm: true,
    });
    if (userErr || !created.user) {
      console.error("createUser failed", userErr);
      return json({ error: "Could not create the admin account." }, 500);
    }

    const { error: profErr } = await admin
      .from("profiles")
      .insert({ id: created.user.id, role: "admin", username, must_change: false });
    if (profErr) {
      console.error("profile insert failed", profErr);
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: "Could not save the admin profile." }, 500);
    }

    // Two people running setup at the same moment: keep neither, let them try again.
    if ((await countAdmins()) > 1) {
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: "Setup is already done." }, 409);
    }

    return json({ ok: true });
  } catch (e) {
    console.error("bootstrap-admin error", e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
