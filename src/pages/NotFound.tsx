import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="landing">
      <div className="choice-box not-found">
        <h1 className="choice-title">Page not found</h1>
        <p className="choice-sub">The page you are looking for does not exist or was moved.</p>
        <Link to="/" className="btn-add">
          Back to home
        </Link>
      </div>
    </div>
  );
}