import type { ReactNode } from "react";
import { BRAND } from "../lib/brand";

/** Shared blue-and-white layout for the landing and login pages. */
export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-side">
        <div className="auth-side-inner">
          <h1 className="auth-name">{BRAND.name}</h1>
          {BRAND.school && <p className="auth-school">{BRAND.school}</p>}
          <p className="auth-tagline">
            Daily time records and weekly reports for on-the-job training, in one place.
          </p>
          <ul className="auth-points">
            <li>Track rendered hours per week</li>
            <li>See weekly report submissions</li>
            <li>Monitor progress to the required hours</li>
          </ul>
        </div>
      </aside>
      <main className="auth-main">{children}</main>
    </div>
  );
}