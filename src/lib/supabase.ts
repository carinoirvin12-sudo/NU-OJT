import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  throw new Error(
    "Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Add them to .env.local (and to Vercel)."
  );
}

// Only the publishable key belongs here. Never put the service_role / secret key in the app.
export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true },
});