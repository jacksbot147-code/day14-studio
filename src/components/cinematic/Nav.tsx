"use client";

/**
 * cinematic/Nav — fixed top nav.
 *
 * Four plain links plus one accent action. On small screens the links move
 * into a Menu button; "Book a call" stays visible. The current page is marked.
 */

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { bookingLink } from "@/lib/site";

const LINKS = [
  { href: "/platform", label: "Platform" },
  { href: "/#work", label: "Work", match: "/#work" },
  { href: "/pricing", label: "Pricing" },
  { href: "/geo", label: "AI search", title: "GEO — show up when someone asks an AI who to hire" },
] as const;

export function Nav({ linkBase = "" }: { linkBase?: string } = {}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [navEl, setNavEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const onScroll = () => {
      navEl?.classList.toggle("cin-nav-scrolled", window.scrollY > 24);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [navEl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const workHref = linkBase ? `${linkBase}#work` : "/#work";

  return (
    <nav ref={setNavEl} className="cin-nav" aria-label="Primary">
      <a className="cin-skip" href="#main">
        Skip to content
      </a>
      <a href={linkBase || "/"} className="cin-brand">
        <b>14</b>
        Day14
        <span className="cin-sr-only"> home</span>
      </a>
      <div
        id="cin-menu"
        className={open ? "cin-nlinks is-open" : "cin-nlinks"}
      >
        {LINKS.map((link) => {
          const href = link.label === "Work" ? workHref : link.href;
          const current =
            link.href === "/platform"
              ? pathname === "/platform" || pathname.startsWith("/platform/")
              : pathname === link.href;
          return (
            <a
              key={link.label}
              href={href}
              aria-current={current ? "page" : undefined}
              title={"title" in link ? link.title : undefined}
              onClick={() => setOpen(false)}
            >
              {link.label}
            </a>
          );
        })}
      </div>
      <a {...bookingLink()} className="cin-btn cin-btn-glow" data-cta="book_nav" aria-current={pathname === "/book" ? "page" : undefined}>
        Book a call
      </a>
      <button
        type="button"
        className="cin-nav-toggle"
        aria-expanded={open}
        aria-controls="cin-menu"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Close" : "Menu"}
      </button>
    </nav>
  );
}

export default Nav;
