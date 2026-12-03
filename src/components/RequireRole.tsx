import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { getCurrentAccount, whenAuthReady } from "../lib/auth";
import type { Role } from "../lib/storage";

export default function RequireRole({ role }: { role: Role }) {
  const [ready, setReady] = useState(false);

  // The saved login is checked with Supabase once, when the app opens.
  useEffect(() => {
    let alive = true;
    whenAuthReady().then(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!ready) {
    return <p style={{ padding: "48px 0", textAlign: "center", color: "var(--muted)" }}>Loading...</p>;
  }

  const account = getCurrentAccount();
  if (!account || account.role !== role) return <Navigate to="/" replace />;
  if (role === "student" && (!account.studentId || account.mustChange)) {
    return <Navigate to="/login/student" replace />;
  }
  return <Outlet />;
}