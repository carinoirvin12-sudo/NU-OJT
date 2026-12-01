import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Layout from "./components/Layout";
import RequireRole from "./components/RequireRole";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import StudentHome from "./pages/student/StudentHome";
import StudentDTR from "./pages/student/StudentDTR";
import StudentReport from "./pages/student/StudentReport";
import StudentApplication from "./pages/student/StudentApplication";
import StudentMou from "./pages/student/StudentMou";
import AdminDashboard from "./pages/admin/AdminDashboard";
import AdminStudents from "./pages/admin/AdminStudents";
import AdminDTR from "./pages/admin/AdminDTR";
import AdminReports from "./pages/admin/AdminReports";
import AdminApplications from "./pages/admin/AdminApplications";
import AdminMou from "./pages/admin/AdminMou";
import NotFound from "./pages/NotFound";

const studentLinks = [
  { to: "/student/home", label: "Home" },
  { to: "/student/dtr", label: "DTR" },
  { to: "/student/report", label: "Weekly Report" },
  { to: "/student/application", label: "Application Form" },
  { to: "/student/mou", label: "MOU" },
];

const adminLinks = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/students", label: "Students" },
  { to: "/admin/dtr", label: "DTR" },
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