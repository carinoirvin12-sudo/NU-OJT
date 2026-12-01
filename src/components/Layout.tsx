import { useEffect, useRef } from "react";
import { NavLink, Outlet, Link, useLocation } from "react-router-dom";
import { setSession } from "../lib/storage";
import Toaster from "./Toaster";
import { BRAND } from "../lib/brand";
import { usePageTitle } from "../lib/usePageTitle";
import "./Layout.css";

type Props = { title: string; links: { to: string; label: string }[] };

export default function Layout({ title, links }: Props) {
  const { pathname } = useLocation();
  // Tab title: "DTR | Admin | OJT Tracker"
  const current = links.find((l) => pathname.startsWith(l.to));
  usePageTitle(current ? `${current.label} | ${title}` : title);
  // The admin DTR grid needs more horizontal room than the other pages.
  const wide = pathname.startsWith("/admin/dtr");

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

  // Clicking the link of the page you are already on scrolls back up too.
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  return (
    <>
      <nav ref={navRef} className="nav no-print">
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
        <Link to="/" className="nav-exit" onClick={() => setSession(null)}>
          Logout
        </Link>
      </nav>
      <main className={wide ? "container wide" : "container"}>
        <Outlet />
      </main>
      <Toaster />
    </>
  );
}