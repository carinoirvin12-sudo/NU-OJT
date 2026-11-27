import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Layout from "./components/Layout";
import RequireRole from "./components/RequireRole";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import StudentDTR from "./pages/student/StudentDTR";
import StudentReport from "./pages/student/StudentReport";
import StudentApplication from "./pages/student/StudentApplication";
import AdminDashboard from "./pages/admin/AdminDashboard";
import AdminStudents from "./pages/admin/AdminStudents";
import AdminDTR from "./pages/admin/AdminDTR";
import AdminReports from "./pages/admin/AdminReports";
import AdminApplications from "./pages/admin/AdminApplications";
import NotFound from "./pages/NotFound";

const studentLinks = [
  { to: "/student/dtr", label: "DTR" },
  { to: "/student/report", label: "Weekly Report" },
  { to: "/student/application", label: "Application Form" },
];

const adminLinks = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/students", label: "Students" },
  { to: "/admin/dtr", label: "DTR" },
  { to: "/admin/reports", label: "Weekly Reports" },
  { to: "/admin/applications", label: "Applications" },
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
            <Route index element={<Navigate to="dtr" replace />} />
            <Route path="dtr" element={<StudentDTR />} />
            <Route path="report" element={<StudentReport />} />
            <Route path="application" element={<StudentApplication />} />
          </Route>
        </Route>

        <Route element={<RequireRole role="admin" />}>
          <Route path="/admin" element={<Layout title="Admin" links={adminLinks} />}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<AdminDashboard />} />
            <Route path="students" element={<AdminStudents />} />
            <Route path="dtr" element={<AdminDTR />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="applications" element={<AdminApplications />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}