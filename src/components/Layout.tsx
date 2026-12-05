import { Suspense, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, Link, useLocation, useNavigate } from "react-router-dom";
import { getLastActive, markActive } from "../lib/storage";
import { getCurrentAccount, logout } from "../lib/auth";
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

export default function Layout({ title, links }: Props) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // Tab title: "DTR | Admin | OJT Tracker"
  const current = links.find((l) => pathname.startsWith(l.to));
  usePageTitle(current ? `${current.label} | ${title}` : title);
  // The admin DTR grid needs more horizontal room than the other pages.
  const wide = pathname.startsWith("/admin/dtr");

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
      <nav ref={navRef} className={canSearch ? "nav nav-has-search no-print" : "nav no-print"}>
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
        <Link
          to="/"
          className="nav-exit"
          onClick={(e) => {
            e.preventDefault(); // ask first, so a stray tap does not log you out
            setConfirmLogout(true);
          }}
        >
          Logout
        </Link>
      </nav>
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