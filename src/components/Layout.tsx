import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { getLastActive, markActive, load } from "../lib/storage";
import type { Student } from "../lib/storage";
import { getCurrentAccount, logout } from "../lib/auth";
import { getLastHydratedAt, reloadData } from "../lib/db";
import { toast } from "../lib/toast";
import { isDirty, subscribeDirty } from "../lib/useDirty";
import { useDataVersion } from "../lib/useDataVersion";
import Toaster from "./Toaster";
import ConfirmDialog from "./ConfirmDialog";
import GlobalSearch from "./GlobalSearch";
import { findStudentShortcut } from "../lib/shortcut";
import { BRAND } from "../lib/brand";
import { usePageTitle } from "../lib/usePageTitle";
import "./Layout.css";

// Auto-logout after a period without any activity.
//  - Admin: 15 minutes (shared computers), with a warning in the last minute.
//  - Student: 30 days, so they stay logged in on their own phone. No warning pop-up for that.
const ADMIN_IDLE_MS = 15 * 60_000;
const STUDENT_IDLE_MS = 30 * 24 * 60 * 60_000;
const WARNING_MS = 60 * 1000;
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "wheel"];

type Props = { title: string; links: { to: string; label: string }[] };

/** How old the downloaded data is, with a button to refresh it now. */
function SyncButton({
  lastSyncedAt,
  refreshing,
  failed,
  paused,
  onRefresh,
}: {
  lastSyncedAt: number;
  refreshing: boolean;
  failed: boolean;
  paused: boolean;
  onRefresh: () => void;
}) {
  // Re-read the clock every half minute so "2m ago" stays honest.
  const [now, setNow] = useState(lastSyncedAt);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const age = Math.max(0, now - lastSyncedAt);
  const minutes = Math.floor(age / 60_000);
  const hours = Math.floor(minutes / 60);
  const label =
    age < 45_000
      ? "Updated just now"
      : minutes < 60
        ? `Updated ${Math.max(1, minutes)}m ago`
        : hours < 24
          ? `Updated ${hours}h ago`
          : `Updated ${new Date(lastSyncedAt).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            })}`;
  const text = refreshing
    ? "Refreshing..."
    : failed
      ? "Refresh failed"
      : paused
        ? "Unsaved changes"
        : label;
  const hint = refreshing
    ? "Downloading the latest data..."
    : failed
      ? "Could not refresh. Click to try again."
      : paused
        ? "Auto-refresh is paused while you have unsaved changes."
        : `${label}. Click to refresh.`;

  return (
    <button
      type="button"
      className={
        "nav-sync" +
        (refreshing ? " is-syncing" : "") +
        (failed ? " is-failed" : "") +
        (paused ? " is-paused" : "")
      }
      onClick={onRefresh}
      disabled={refreshing || paused}
      title={hint}
      aria-label={hint}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 11a8 8 0 0 0-14.9-3M4 5v4h4" />
        <path d="M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4" />
      </svg>
      <span className="nav-sync-label">{text}</span>
    </button>
  );
}

/** Round account button in the top bar. Opens a small menu with who is logged in and Log out. */
function AccountMenu({ name, role, onLogout }: { name: string; role: string; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("touchstart", away, { passive: true });
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("touchstart", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="nav-account" ref={box}>
      <button
        type="button"
        className="nav-account-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((o) => !o)}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="8.5" r="3.6" />
          <path d="M4.8 20c.9-3.6 3.7-5.4 7.2-5.4s6.3 1.8 7.2 5.4" />
        </svg>
      </button>
      {open && (
        <div className="nav-account-menu" role="menu">
          <div className="nav-account-who">
            <strong>{name}</strong>
            <span>{role}</span>
          </div>
          <button
            type="button"
            role="menuitem"
            className="nav-account-logout"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

/** Icons and short names for the phone's bottom bar (students). */
const TAB_LABEL: Record<string, string> = {
  home: "Home",
  dtr: "DTR",
  activities: "Activities",
  report: "Reports",
  application: "Form",
  mou: "MOU",
};
function TabIcon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    home: (
      <>
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5.5 10v9.5h13V10" />
        <path d="M10 19.5v-5h4v5" />
      </>
    ),
    dtr: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </>
    ),
    activities: <path d="m12 3.8 2.5 5.1 5.6.8-4.05 3.95.95 5.55L12 16.5l-5 2.7.95-5.55L3.9 9.7l5.6-.8z" />,
    report: (
      <>
        <path d="M7 3.5h7l4 4V20.5H7z" />
        <path d="M14 3.5V8h4" />
        <path d="M9.5 12.5h5M9.5 16h5" />
      </>
    ),
    application: (
      <>
        <rect x="6" y="5" width="12" height="15.5" rx="2" />
        <path d="M9.5 5V3.8h5V5" />
        <path d="M9.5 11h5M9.5 14.5h5" />
      </>
    ),
    mou: (
      <>
        <path d="M7 3.5h7l4 4V20.5H7z" />
        <path d="M14 3.5V8h4" />
        <path d="m9.5 14.5 2 2 3.5-4" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? <circle cx="12" cy="12" r="8" />}
    </svg>
  );
}

export default function Layout({ title, links }: Props) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // Tab title: "DTR | Admin | OJT Tracker"
  const current = links.find((l) => pathname.startsWith(l.to));
  usePageTitle(current ? `${current.label} | ${title}` : title);
  // The admin DTR grid and the activities table need more horizontal room than the other pages.
  const wide = pathname.startsWith("/admin/dtr") || pathname.startsWith("/admin/activities");

  // ---------- staying fresh ----------
  // Data is downloaded once at login. Quietly download it again when the tab
  // comes back to the front, and every few minutes, so a record added on another
  // device shows up without a page reload. Unsaved forms pause this.
  useDataVersion(); // re-render the "Updated ..." label after each refresh
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const working = useRef(false);
  const dirty = useSyncExternalStore(subscribeDirty, isDirty, isDirty);

  const refresh = useCallback(async (manual: boolean) => {
    if (working.current) return;
    if (!manual && isDirty()) return;
    working.current = true;
    setRefreshing(true);
    setRefreshFailed(false);
    try {
      await reloadData();
    } catch {
      setRefreshFailed(true);
      if (manual) toast("Could not refresh. Check your internet, then try again.", "error");
    } finally {
      working.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const AUTO_MS = 5 * 60_000;
    const quietRefresh = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - getLastHydratedAt() < 60_000) return; // already fresh
      void refresh(false);
    };
    const timer = setInterval(quietRefresh, AUTO_MS);
    document.addEventListener("visibilitychange", quietRefresh);
    window.addEventListener("focus", quietRefresh);
    window.addEventListener("online", quietRefresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", quietRefresh);
      window.removeEventListener("focus", quietRefresh);
      window.removeEventListener("online", quietRefresh);
    };
  }, [refresh]);

  // Admins can jump to any student from any page with Ctrl/Cmd + K.
  const canSearch = title === "Admin";
  const [searchOpen, setSearchOpen] = useState(false);
  const searchKey = findStudentShortcut();
  useEffect(() => {
    if (!canSearch) return;
    function onFindKey(e: KeyboardEvent) {
      const isK = e.code === "KeyK" || e.key.toLowerCase() === "k";
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || !isK) return;
      // Ctrl/Cmd + K where the browser allows it, Ctrl/Cmd + Alt + K everywhere.
      e.preventDefault();
      e.stopPropagation();
      setSearchOpen((open) => !open);
    }
    window.addEventListener("keydown", onFindKey, { capture: true });
    return () => window.removeEventListener("keydown", onFindKey, { capture: true });
  }, [canSearch]);

  // Students get a bottom tab bar on phones. Tell the page so it leaves room for it.
  const isStudent = title === "Student";
  useEffect(() => {
    document.documentElement.classList.toggle("has-tabbar", isStudent);
    return () => document.documentElement.classList.remove("has-tabbar");
  }, [isStudent]);

  const account = getCurrentAccount();
  const accountName =
    (account?.studentId
      ? load<Student[]>("ojt_students", []).find((s) => s.id === account.studentId)?.name
      : undefined) ??
    account?.username ??
    title;

  // Tell the CSS how tall the navbar is, so sticky section tabs sit right under it.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const setHeight = () =>
      document.documentElement.style.setProperty("--nav-h", `${el.offsetHeight}px`);
    setHeight();
    const ro = new ResizeObserver(setHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Opening another page always starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // On phones the links sit in one swipeable row: keep the current page's link in view.
  useEffect(() => {
    document
      .querySelector(".nav-links a.active")
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [pathname]);

  // Auto-logout after a while without activity (important on shared computers).
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const warningRef = useRef(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  useEffect(() => {
    if (getLastActive() === null) markActive(); // a login from before this feature existed

    let lastMark = 0;
    function onActivity(e: Event) {
      // Only moving the mouse does not dismiss the warning; a click, key press or touch does.
      if (e.type === "mousemove" && warningRef.current) return;
      const now = Date.now();
      if (now - lastMark < 1000) return; // at most once a second
      lastMark = now;
      markActive();
      if (warningRef.current) {
        warningRef.current = false; // the warning goes away right away, not at the next check
        setSecondsLeft(null);
      }
    }

    function check() {
      if (!getCurrentAccount()) {
        navigate("/", { replace: true }); // logged out in another tab
        return;
      }
      const isStudent = getCurrentAccount()?.role === "student";
      const limit = isStudent ? STUDENT_IDLE_MS : ADMIN_IDLE_MS;
      const idle = Date.now() - (getLastActive() ?? Date.now());
      if (idle >= limit) {
        void logout();
        navigate("/", { replace: true });
        return;
      }
      const warn = !isStudent && idle >= limit - WARNING_MS;
      warningRef.current = warn;
      setSecondsLeft(warn ? Math.ceil((limit - idle) / 1000) : null);
    }

    ACTIVITY_EVENTS.forEach((ev) =>
      window.addEventListener(ev, onActivity, { passive: true, capture: true })
    );
    document.addEventListener("visibilitychange", check);
    check(); // also catches a session that was left open for days
    const timer = setInterval(check, 1000);
    return () => {
      ACTIVITY_EVENTS.forEach((ev) =>
        window.removeEventListener(ev, onActivity, { capture: true })
      );
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, [navigate]);

  function stayLoggedIn() {
    markActive();
    warningRef.current = false;
    setSecondsLeft(null);
  }
  function logoutNow() {
    void logout();
    navigate("/", { replace: true });
  }

  // Clicking the link of the page you are already on scrolls back up too.
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  return (
    <>
      <nav
        ref={navRef}
        className={
          "nav no-print" + (canSearch ? " nav-has-search" : "") + (isStudent ? " nav-student" : "")
        }
      >
        <strong className="nav-brand">
          <span className="nav-brand-name">{BRAND.name}</span>
          <span className="nav-role">{title}</span>
        </strong>
        <div className="nav-links">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end onClick={scrollToTop}>
              {l.label}
            </NavLink>
          ))}
        </div>
        <SyncButton
          lastSyncedAt={getLastHydratedAt()}
          refreshing={refreshing}
          failed={refreshFailed}
          paused={dirty}
          onRefresh={() => void refresh(true)}
        />
        {canSearch && (
          <button
            type="button"
            className="nav-search"
            onClick={() => setSearchOpen(true)}
            title={`Find a student (${searchKey})`}
            aria-label={`Find a student (${searchKey})`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <span className="nav-search-label">Find student</span>
            <kbd className="nav-search-key">{searchKey}</kbd>
          </button>
        )}
        {/* Log out lives in this menu and asks first, so a stray tap does not log you out. */}
        <AccountMenu name={accountName} role={title} onLogout={() => setConfirmLogout(true)} />
      </nav>

      {isStudent && (
        <nav className="tabbar no-print" aria-label="Student pages">
          {links.map((l) => {
            const key = l.to.split("/").pop() ?? "";
            return (
              <NavLink key={l.to} to={l.to} end onClick={scrollToTop}>
                <TabIcon name={key} />
                <span>{TAB_LABEL[key] ?? l.label}</span>
              </NavLink>
            );
          })}
        </nav>
      )}
      <main className={wide ? "container wide" : "container"}>
        {/* Each page loads when it is first opened, so the navbar stays and only this part shows "Loading". */}
        <Suspense
          fallback={
            <p style={{ padding: "48px 0", textAlign: "center", color: "var(--muted)" }}>
              Loading...
            </p>
          }
        >
          <Outlet />
        </Suspense>
      </main>
      <Toaster />

      {canSearch && searchOpen && (
        <GlobalSearch shortcut={searchKey} onClose={() => setSearchOpen(false)} />
      )}

      {confirmLogout && (
        <ConfirmDialog
          title="Log out?"
          message="You will need to log in again to continue."
          confirmLabel="Log out"
          onConfirm={() => {
            setConfirmLogout(false);
            logoutNow();
          }}
          onCancel={() => setConfirmLogout(false)}
        />
      )}

      {secondsLeft !== null && (
        <div className="modal-backdrop no-print" role="alertdialog" aria-modal="true" aria-labelledby="idle-title">
          <div className="modal">
            <h2 id="idle-title">Are you still there?</h2>
            <p>
              For your security, you will be logged out in{" "}
              <strong>
                {secondsLeft} second{secondsLeft === 1 ? "" : "s"}
              </strong>{" "}
              because there was no activity.
            </p>
            <div className="modal-actions">
              <button className="btn-add" onClick={stayLoggedIn} autoFocus>
                Stay logged in
              </button>
              <button className="btn-secondary" onClick={logoutNow}>
                Log out now
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}