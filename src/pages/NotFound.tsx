import { Link } from "react-router-dom";
import { usePageTitle } from "../lib/usePageTitle";

export default function NotFound() {
  usePageTitle("Page not found");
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