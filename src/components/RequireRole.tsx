import { Navigate, Outlet } from "react-router-dom";
import { getCurrentAccount } from "../lib/auth";
import type { Role } from "../lib/storage";

export default function RequireRole({ role }: { role: Role }) {
  const account = getCurrentAccount();

  if (!account || account.role !== role) return <Navigate to="/" replace />;
  if (role === "student" && (!account.studentId || account.mustChange)) {
    return <Navigate to="/login/student" replace />;
  }
  return <Outlet />;
}