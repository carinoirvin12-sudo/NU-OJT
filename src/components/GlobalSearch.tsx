import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { load } from "../lib/storage";
import type { Student } from "../lib/storage";
import { getAccounts } from "../lib/auth";
import "./GlobalSearch.css";

type Step = "student" | "action";

type Destination = {
  id: string;
  label: string;
  hint: string;
  to: string;
  icon: ReactNode;
};

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const DESTINATIONS: Destination[] = [
  {
    id: "dtr",
    label: "Daily Time Record",
    hint: "Hours, weeks, and evaluations",
    to: "/admin/dtr",
    icon: (
      <svg {...iconProps}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
  {
    id: "activities",
    label: "School Activities",
    hint: "Approve uploaded activities and proof",
    to: "/admin/activities",
    icon: (
      <svg {...iconProps}>
        <path d="M5 4h14v16H5z" />
        <path d="M9 8h6M9 12h6M9 16h4" />
      </svg>
    ),
  },
  {
    id: "reports",
    label: "Weekly Reports",
    hint: "Mark weeks passed or not passed",
    to: "/admin/reports",
    icon: (
      <svg {...iconProps}>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v4h4" />
        <path d="M9 12h6M9 16h6" />
      </svg>
    ),
  },
  {
    id: "applications",
    label: "Application Form",
    hint: "Internship application and photo",
    to: "/admin/applications",
    icon: (
      <svg {...iconProps}>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M9 4h6v3H9z" />
        <path d="M9 11h6M9 15h4" />
      </svg>
    ),
  },
  {
    id: "mou",
    label: "MOU",
    hint: "Company status and contact details",
    to: "/admin/mou",
    icon: (
      <svg {...iconProps}>
        <path d="M4 20l4-1 10-10-3-3L5 16z" />
        <path d="M14 6l3 3" />
      </svg>
    ),
  },
  {
    id: "students",
    label: "Student Record",
    hint: "Edit details and account",
    to: "/admin/students",
    icon: (
      <svg {...iconProps}>
        <circle cx="12" cy="8" r="3.5" />
        <path d="M5 20c0-3.3 3.1-6 7-6s7 2.7 7 6" />
      </svg>
    ),
  },
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** A small "spotlight" popup for jumping straight to one student from any admin page. */
export default function GlobalSearch({
  onClose,
  shortcut,
}: {
  onClose: () => void;
  shortcut: string;
}) {
  const navigate = useNavigate();
  const students = useMemo(() => load<Student[]>("ojt_students", []), []);
  const usernames = useMemo(() => {
    const map = new Map<string, string>();
    for (const account of getAccounts()) {
      if (account.studentId) map.set(account.studentId, account.username);
    }
    return map;
  }, []);

  const [query, setQuery] = useState("");
  const [step, setStep] = useState<Step>("student");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const previousFocus = useRef<HTMLElement | null>(null);

  const q = query.trim().toLowerCase();
  const { results, total } = useMemo(() => {
    const words = q ? q.split(/\s+/).filter(Boolean) : [];
    const rank = (st: Student) => {
      if (!q) return 3;
      const name = st.name.toLowerCase();
      if (name.startsWith(q)) return 0;
      if (name.split(/\s+/).some((part) => part.startsWith(q))) return 1;
      if (st.studentNo.toLowerCase().startsWith(q)) return 2;
      return 3;
    };
    const matched = students
      .filter((st) => {
        if (words.length === 0) return true;
        const hay = [
          st.name,
          st.studentNo,
          st.company,
          st.section ?? "",
          usernames.get(st.id) ?? "",
        ]
          .join(" ")
          .toLowerCase();
        return words.every((word) => hay.includes(word));
      })
      .sort(
        (a, b) =>
          rank(a) - rank(b) ||
          (a.order ?? 1e9) - (b.order ?? 1e9) ||
          a.name.localeCompare(b.name)
      );
    return { total: matched.length, results: matched.slice(0, 40) };
  }, [students, usernames, q]);

  const selected = selectedId ? students.find((st) => st.id === selectedId) ?? null : null;
  const listLength = step === "student" ? results.length : DESTINATIONS.length;
  const safeActive = Math.min(active, Math.max(0, listLength - 1));

  // Focus the input, keep the page behind from scrolling, and give focus back on close.
  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus.current?.focus?.();
    };
  }, []);

  // Keep the input focused when moving between the student list and the actions,
  // so Escape and the arrow keys always work (a click can otherwise drop focus).
  useEffect(() => {
    inputRef.current?.focus();
  }, [step]);

  // Keep the arrow-key selection visible.
  useEffect(() => {
    itemRefs.current[safeActive]?.scrollIntoView({ block: "nearest" });
  }, [safeActive, step]);

  function chooseStudent(st: Student) {
    setSelectedId(st.id);
    setStep("action");
    setActive(0);
  }

  function go(destination: Destination) {
    if (!selected) return;
    navigate(destination.to, { state: { focusStudent: selected.id } });
    onClose();
  }

  function backToStudents() {
    setStep("student");
    setActive(0);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (step === "action") backToStudents();
      else onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.max(0, listLength - 1)));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (step === "student") {
        const st = results[safeActive];
        if (st) chooseStudent(st);
      } else {
        const destination = DESTINATIONS[safeActive];
        if (destination) go(destination);
      }
    }
  }

  const meta = (st: Student) =>
    [st.studentNo, st.section, st.company].filter(Boolean).join(" · ") || "No section or company";

  return (
    <div
      className="gs-backdrop no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="gs-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Find a student"
        onKeyDown={onKeyDown}
      >
        <div className="gs-search">
          <svg {...iconProps} className="gs-search-icon">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            ref={inputRef}
            className="gs-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setStep("student");
              setSelectedId(null);
              setActive(0);
            }}
            placeholder="Search name, student no., or company..."
            aria-label="Search students"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className="gs-key">Esc</kbd>
        </div>

        <div className="gs-body">
          {step === "student" ? (
            students.length === 0 ? (
              <p className="gs-empty">No students yet. Add one in the Students tab.</p>
            ) : results.length === 0 ? (
              <p className="gs-empty">
                No students match <strong>“{query.trim()}”</strong>.
              </p>
            ) : (
              <>
                <p className="gs-label">
                  {q ? `${total} match${total === 1 ? "" : "es"}` : "Students"}
                  {total > results.length ? ` · showing first ${results.length}` : ""}
                </p>
                <ul className="gs-list" role="listbox" aria-label="Students">
                  {results.map((st, i) => (
                    <li key={st.id} role="presentation">
                      <button
                        type="button"
                        role="option"
                        aria-selected={i === safeActive}
                        className={i === safeActive ? "gs-item active" : "gs-item"}
                        ref={(el) => {
                          itemRefs.current[i] = el;
                        }}
                        onMouseMove={() => setActive(i)}
                        onClick={() => chooseStudent(st)}
                      >
                        <span className="gs-avatar">{initials(st.name)}</span>
                        <span className="gs-item-main">
                          <span className="gs-item-name">{st.name}</span>
                          <span className="gs-item-meta">{meta(st)}</span>
                        </span>
                        <span className="gs-item-go" aria-hidden="true">
                          ↵
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )
          ) : (
            selected && (
              <>
                <button type="button" className="gs-back" onClick={backToStudents}>
                  <span aria-hidden="true">←</span> All students
                </button>
                <div className="gs-student">
                  <span className="gs-avatar">{initials(selected.name)}</span>
                  <span className="gs-item-main">
                    <span className="gs-item-name">{selected.name}</span>
                    <span className="gs-item-meta">{meta(selected)}</span>
                  </span>
                </div>
                <ul className="gs-actions" role="menu" aria-label={`Open ${selected.name}`}>
                  {DESTINATIONS.map((destination, i) => (
                    <li key={destination.id} role="presentation">
                      <button
                        type="button"
                        role="menuitem"
                        className={i === safeActive ? "gs-action active" : "gs-action"}
                        ref={(el) => {
                          itemRefs.current[i] = el;
                        }}
                        onMouseMove={() => setActive(i)}
                        onClick={() => go(destination)}
                      >
                        <span className="gs-action-icon" aria-hidden="true">
                          {destination.icon}
                        </span>
                        <span className="gs-action-text">
                          <strong>{destination.label}</strong>
                          <span>{destination.hint}</span>
                        </span>
                        <span className="gs-action-go" aria-hidden="true">
                          ↵
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )
          )}
        </div>

        <div className="gs-foot">
          <span>
            <kbd className="gs-key">↑</kbd>
            <kbd className="gs-key">↓</kbd> move
          </span>
          <span>
            <kbd className="gs-key">↵</kbd> open
          </span>
          <span>
            <kbd className="gs-key">Esc</kbd> {step === "action" ? "back" : "close"}
          </span>
          <span className="gs-foot-tip">{shortcut} on any page</span>
        </div>
      </div>
    </div>
  );
}
