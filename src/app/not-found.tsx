import type { Metadata } from "next";
import Link from "next/link";
import { Nav } from "@/components/cinematic/Nav";
import { SiteFooter } from "@/components/cinematic/SiteFooter";
import { RequestedPath } from "@/components/requested-path";

export const metadata: Metadata = {
  title: "Page not found",
  description:
    "We didn't build this one. Here's what's actually live on Day14.",
  robots: { index: false, follow: true },
};

const LINKS: Array<{ href: string; label: string }> = [
  { href: "/", label: "Home" },
  { href: "/platform", label: "Platform" },
  { href: "/pricing", label: "Pricing" },
  { href: "/geo", label: "AI search" },
  { href: "/book", label: "Book a call" },
  { href: "/#work", label: "Work" },
];

export default function NotFound() {
  return (
    <div className="cinematic" id="top">
      <Nav linkBase="/" />
      <main id="main" className="cin-page">
        <header className="cin-page-hero">
          <p className="cin-kicker">Error 404</p>
          <h1 className="cin-page-h1">Page not found.</h1>
          <p className="cin-page-lede">
            We didn&rsquo;t build this one. (Yet.) Try one of these instead:
          </p>
        </header>
        <ul className="cin-foot-nav" style={{ listStyle: "none", padding: 0, margin: "28px 0" }}>
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href}>{l.label}</Link>
            </li>
          ))}
        </ul>
        <p>
          <Link href="/" className="cin-btn cin-btn-glow">
            Back to home
          </Link>
        </p>
        <RequestedPath />
      </main>
      <SiteFooter />
    </div>
  );
}
