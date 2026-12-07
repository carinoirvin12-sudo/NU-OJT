import { lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Layout from "./components/Layout";
import RequireRole from "./components/RequireRole";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";

// Each page is downloaded the first time it is opened, so the first screen loads faster.
const StudentHome = lazy(() => import("./pages/student/StudentHome"));
const StudentDTR = lazy(() => import("./pages/student/StudentDTR"));
const StudentReport = lazy(() => import("./pages/student/StudentReport"));
const StudentApplication = lazy(() => import("./pages/student/StudentApplication"));
const StudentMou = lazy(() => import("./pages/student/StudentMou"));
const StudentActivities = lazy(() => import("./pages/student/StudentActivities"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const AdminStudents = lazy(() => import("./pages/admin/AdminStudents"));
const AdminDTR = lazy(() => import("./pages/admin/AdminDTR"));
const AdminActivities = lazy(() => import("./pages/admin/AdminActivities"));
const AdminReports = lazy(() => import("./pages/admin/AdminReports"));
const AdminApplications = lazy(() => import("./pages/admin/AdminApplications"));
const AdminMou = lazy(() => import("./pages/admin/AdminMou"));

// After a new version is published, a tab that was left open can no longer find its old page files.
// Reload once to get the new ones (but never in a loop).
window.addEventListener("vite:preloadError", () => {
  try {
    const last = Number(sessionStorage.getItem("ojt_reloaded_at") || 0);
    if (Date.now() - last < 10_000) return;
    sessionStorage.setItem("ojt_reloaded_at", String(Date.now()));
  } catch {
    // ignore
  }
  window.location.reload();
});

const studentLinks = [
  { to: "/student/home", label: "Home" },
  { to: "/student/dtr", label: "DTR" },
  { to: "/student/activities", label: "School Activities" },
  { to: "/student/report", label: "Weekly Report" },
  { to: "/student/application", label: "Application Form" },
  { to: "/student/mou", label: "MOU" },
];

const adminLinks = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/students", label: "Students" },
  { to: "/admin/dtr", label: "DTR" },
  { to: "/admin/activities", label: "School Activities" },
  { to: "/admin/reports", label: "Weekly Reports" },
  { to: "/admin/applications", label: "Applications" },
  { to: "/admin/mou", label: "MOU" },
];

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login/student" element={<Login role="student" />} />
        <Route path="/login/admin" element={<Login role="admin" />} />

        <Route element={<RequireRole role="student" />}>
          <Route path="/student" element={<Layout title="Student" links={studentLinks} />}>
            <Route index element={<Navigate to="home" replace />} />
            <Route path="home" element={<StudentHome />} />
            <Route path="dtr" element={<StudentDTR />} />
            <Route path="activities" element={<StudentActivities />} />
            <Route path="report" element={<StudentReport />} />
            <Route path="application" element={<StudentApplication />} />
            <Route path="mou" element={<StudentMou />} />
          </Route>
        </Route>

        <Route element={<RequireRole role="admin" />}>
          <Route path="/admin" element={<Layout title="Admin" links={adminLinks} />}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<AdminDashboard />} />
            <Route path="students" element={<AdminStudents />} />
            <Route path="dtr" element={<AdminDTR />} />
            <Route path="activities" element={<AdminActivities />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="applications" element={<AdminApplications />} />
            <Route path="mou" element={<AdminMou />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}