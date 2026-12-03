import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { needsAdminSetup, login, createFirstAdmin, changeStudentPassword } from "../lib/auth";
import type { Role } from "../lib/storage";
import AuthShell from "../components/AuthShell";
import PasswordInput from "../components/PasswordInput";
import { usePageTitle } from "../lib/usePageTitle";

export default function Login({ role }: { role: Role }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "change">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState(""); // password, or current password when changing
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // Asked from the server: the setup form shows only while no admin exists yet.
  const [firstRun, setFirstRun] = useState(false);
  useEffect(() => {
    if (role !== "admin") return;
    let alive = true;
    needsAdminSetup().then((needs) => {
      if (alive) setFirstRun(needs);
    });
    return () => {
      alive = false;
    };
  }, [role]);
  const changing = role === "student" && mode === "change";

  function openChange() {
    setMode("change");
    setError("");
    setNotice("");
  }

  function backToLogin(message = "") {
    setMode("login");
    setPassword("");
    setNewPassword("");
    setConfirm("");
    setError("");
    setNotice(message);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");

    if (firstRun && password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (changing && newPassword !== confirm) {
      setError("New passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      if (firstRun) {
        const err = await createFirstAdmin(username, password);
        if (err) {
          setError(err);
          return;
        }
        navigate("/admin", { replace: true });
      } else if (changing) {
        const err = await changeStudentPassword(username, password, newPassword);
        if (err) {
          setError(err);
          return;
        }
        backToLogin("Password updated. You can now log in.");
      } else {
        const result = await login(username, password, role);
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.mustChange) {
          setMode("change");
          setNotice("Your password was set by the admin. Please choose a new password to continue.");
          return;
        }
        navigate(role === "admin" ? "/admin" : "/student", { replace: true });
      }
    } finally {
      setBusy(false);
    }
  }

  const title = role === "admin" ? "Admin Login" : changing ? "Change Password" : "Student Login";
  usePageTitle(title);
  const subtitle = firstRun
    ? "First time setup: create the admin account"
    : changing
    ? "Enter your current password and choose a new one"
    : "Enter your username and password";

  return (
    <AuthShell>
      <form className="choice-box" onSubmit={submit}>
        <h2 className="auth-heading">{title}</h2>
        <p className="choice-sub">{subtitle}</p>

        <input
          className="input"
          placeholder="Username"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <PasswordInput
          placeholder={changing ? "Current password" : "Password"}
          autoComplete={firstRun ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        {changing && (
          <>
            <PasswordInput
              placeholder="New password (8+ chars, letters and numbers)"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <PasswordInput
              placeholder="Confirm new password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </>
        )}

        {firstRun && (
          <PasswordInput
            placeholder="Confirm password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        )}

        {role === "student" && mode === "login" && (
          <button type="button" className="btn-link" onClick={openChange}>
            Change Password
          </button>
        )}

        {notice && <p className="success">{notice}</p>}
        {error && <p className="error">{error}</p>}

        <button className="btn-add" type="submit" disabled={busy}>
          {busy
            ? "Please wait..."
            : firstRun
            ? "Create Admin"
            : changing
            ? "Update Password"
            : "Login"}
        </button>

        {changing ? (
          <button type="button" className="btn-link" onClick={() => backToLogin()}>
            Back to Login
          </button>
        ) : (
          <Link to="/" className="btn-link">
            Back
          </Link>
        )}
      </form>
    </AuthShell>
  );
}