import type { ReactNode } from "react";
import { BRAND } from "../lib/brand";

const PREFIX = "National University";

/** Shared blue-and-white layout for the landing and login pages. */
export default function AuthShell({ children }: { children: ReactNode }) {
  // "National University Clark" -> "National University" on the first line, "Clark" on the second.
  const isNU = BRAND.school.startsWith(PREFIX);
  const schoolMain = isNU ? PREFIX : BRAND.school;
  const campus = isNU ? BRAND.school.slice(PREFIX.length).trim() : "";

  return (
    <div className="auth">
      <aside className="auth-side">
        <div className="auth-side-inner">
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <img
              src="/nu-logo.png"
              alt="National University logo"
              draggable={false}
              style={{
                display: "block",
                height: "clamp(60px, 9vw, 84px)", // 60px on phones, up to 84px on desktop
                width: "auto",
                filter: "drop-shadow(0 4px 10px rgba(0, 0, 0, 0.25))",
              }}
            />
            {BRAND.school && (
              <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.2 }}>
                <span
                  style={{
                    fontSize: "1.05rem",
                    fontWeight: 800,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    color: "#fff",
                  }}
                >
                  {schoolMain}
                </span>
                {campus && (
                  <span
                    style={{
                      fontSize: "0.95rem",
                      fontWeight: 600,
                      letterSpacing: "0.04em",
                      color: "#cfdcff",
                    }}
                  >
                    {campus}
                  </span>
                )}
              </div>
            )}
          </div>
          <h1 className="auth-name" style={{ marginBottom: 12 }}>
            {BRAND.name}
          </h1>
          <p className="auth-tagline">
            Daily time records and weekly reports for on-the-job training, in one place.
          </p>
          <ul className="auth-points">
            <li>Track rendered hours per week</li>
            <li>See which weekly reports are passed</li>
            <li>Monitor progress and evaluation milestones</li>
          </ul>
        </div>
      </aside>
      <main className="auth-main">{children}</main>
    </div>
  );
}