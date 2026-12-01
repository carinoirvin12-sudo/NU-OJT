import { Link } from "react-router-dom";
import AuthShell from "../components/AuthShell";
import { usePageTitle } from "../lib/usePageTitle";

function ArrowIcon() {
  return (
    <svg className="choice-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Landing() {
  usePageTitle("Welcome");
  return (
    <AuthShell>
      <div className="choice-box">
        <h2 className="auth-heading">Welcome</h2>
        <p className="choice-sub">Choose how you want to continue</p>

        <Link to="/login/student" className="choice-btn choice-secondary">
          <span className="choice-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path d="M12 4L2 9l10 5 10-5-10-5z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M6 11.5V16c0 1.2 2.7 2.5 6 2.5s6-1.3 6-2.5v-4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
          <span className="choice-text">
            <span>Student</span>
            <span>View your DTR and weekly reports</span>
          </span>
          <ArrowIcon />
        </Link>

        <Link to="/login/admin" className="choice-btn choice-secondary">
          <span className="choice-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path d="M12 3l8 3v6c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V6l8-3z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M9 12l2.2 2.2L15.5 10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="choice-text">
            <span>Admin</span>
            <span>Record DTR and weekly reports</span>
          </span>
          <ArrowIcon />
        </Link>
      </div>
    </AuthShell>
  );
}