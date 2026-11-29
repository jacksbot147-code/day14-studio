"use client";

/**
 * cinematic/Hero — first screen.
 *
 * The photograph is the first paint (next/image, priority). The headline is
 * in the HTML, not parked off-screen until an animation finishes. One accent
 * action: book the 15-minute call. The name/trade/city builder sits in the
 * next section so it doesn't compete with that action.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { prefersReducedMotion } from "./motion";
import { encodePreview } from "@/lib/preview";

interface Trade {
  value: string;
  label: string;
  noun: string;
}

const TRADES: readonly Trade[] = [
  { value: "pool route", label: "Pool service", noun: "Pool" },
  { value: "lawn crew", label: "Lawn / landscaping", noun: "Lawn" },
  { value: "pressure-wash crew", label: "Pressure washing", noun: "Pressure washing" },
  { value: "handyman shop", label: "Handyman", noun: "Handyman" },
  { value: "detailing crew", label: "Mobile detailing", noun: "Detailing" },
  { value: "service business", label: "Other / another trade", noun: "Service" },
];

const titleCase = (s: string) =>
  s.replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1));

export function Hero() {
  const [built, setBuilt] = useState(false);
  const [name, setName] = useState("");
  const [trade, setTrade] = useState(TRADES[0]!.value);
  const [city, setCity] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const buildoutRef = useRef<HTMLDivElement>(null);

  // Panels ease in on scroll. The card itself is visible without this
  // (CSS no longer starts it at opacity 0), so a missed observer still reads.
  useEffect(() => {
    const node = buildoutRef.current;
    if (!node) return;
    const panels = Array.from(node.querySelectorAll<HTMLElement>(".cin-bo-panel"));
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      panels.forEach((p) => p.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io.disconnect();
          panels.forEach((p, i) =>
            window.setTimeout(() => p.classList.add("in"), 80 + i * 70),
          );
        }
      },
      { threshold: 0.25 },
    );
    io.observe(node);
    return () => io.disconnect();
  }, []);

  const biz = name.trim() ? titleCase(name.trim()) : "";
  const cityLabel = city.trim() ? titleCase(city.trim()) : "your area";

  function build(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setPreviewUrl(
      `/preview/${encodePreview({ name: name.trim(), trade, city: city.trim() })}`,
    );
    setBuilt(true);
  }

  const dashTitle = built ? `${biz.toLowerCase()} · admin` : "your business · admin";
  const bookingName = built ? `${biz} — new job` : "New request";
  const jobA = built ? `Mon · ${trade}` : "Mon · route 1";
  const jobB = built ? `Tue · ${trade}` : "Tue · route 2";
  const asstQ = built ? `"Hey ${biz}, this Friday?"` : `"Can you come Friday?"`;

  return (
    <>
      <header id="cin-hero" className="cin-hero">
        <figure className="cin-hero-visual">
          <Image
            src="/images/landing/hero-ambient.png"
            alt="A dark architectural structure at night, crossed by a single ember arc of light."
            fill
            priority
            sizes="100vw"
            quality={75}
            className="cin-hero-img"
          />
        </figure>

        <div className="cin-hero-copy">
          <div className="cin-status">
            <span className="cin-dot" aria-hidden="true" />
            <span>One platform · any service business · built by an operator</span>
          </div>

          <h1>
            {built ? (
              <>
                Meet {biz}. Booked solid in {cityLabel}.
              </>
            ) : (
              <>The system that runs your service business.</>
            )}
          </h1>

          <p className="cin-hero-lede">
            {built ? (
              <>
                Your site, your booking, your back office — assembled around{" "}
                <em>{biz}</em>. It could be live in 14 days.
              </>
            ) : (
              <>
                Site, online booking, customer portal, payments, and a back
                office that runs itself. Pool routes, lawn crews, cleaning
                companies, HVAC shops, salons, restaurants.
              </>
            )}
          </p>

          <div className="cin-hero-actions">
            <a href="/book" className="cin-btn cin-btn-glow" data-cta="book_hero">
              Book a 15-minute call
            </a>
            <a className="cin-text-link" href="#preview">
              Preview it for your business
            </a>
          </div>
        </div>
      </header>

      <section id="preview" className="cin-preview" aria-labelledby="preview-title">
        <h2 id="preview-title">See it with your name on it.</h2>
        <p>Type your business. The preview rebuilds around it.</p>
        <form className="cin-build" onSubmit={build}>
          <div className="cin-build-console">
            <div className="cin-seg">
              <label htmlFor="cin-b-name">Business</label>
              <input
                id="cin-b-name"
                placeholder="Sunny Pools"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="organization"
              />
            </div>
            <div className="cin-seg">
              <label htmlFor="cin-b-trade">Trade</label>
              <select
                id="cin-b-trade"
                value={trade}
                onChange={(e) => setTrade(e.target.value)}
              >
                {TRADES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="cin-seg">
              <label htmlFor="cin-b-city">City</label>
              <input
                id="cin-b-city"
                placeholder="Naples"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                autoComplete="address-level2"
              />
            </div>
            <button type="submit" className="cin-seg-go" data-cta="build_hero">
              Build it
            </button>
          </div>
          <div className="cin-build-hint">
            {built && previewUrl ? (
              <>
                Your preview is live.{" "}
                <a href={previewUrl} data-cta="open_preview">
                  Open your full site preview
                </a>
              </>
            ) : (
              <>Type your business — the page rebuilds around it.</>
            )}
          </div>
        </form>
      </section>

      <section
        className="cin-buildout"
        ref={buildoutRef}
        aria-label="Live admin preview"
      >
        <div className="cin-bo-card">
          <div className="cin-bo-bar">
            <span className="cin-bo-tl" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="cin-bo-title" aria-live="polite">
              {dashTitle}
            </span>
            <span className="cin-bo-live">
              <span className="cin-dot" aria-hidden="true" /> live
            </span>
          </div>
          <div className="cin-bo-grid">
            <div className="cin-bo-panel">
              <div className="cin-bo-hd">booking</div>
              <div className="cin-bo-line acc" />
              <div className="cin-bo-line" style={{ width: "82%" }} />
              <div className="cin-bo-line" style={{ width: "64%" }} />
              <div className="cin-bo-row">
                <span>{bookingName}</span>
                <span className="cin-bo-pill g">booked</span>
              </div>
            </div>
            <div className="cin-bo-panel">
              <div className="cin-bo-hd">job board</div>
              <div className="cin-bo-row">
                <span>{jobA}</span>
                <span className="cin-bo-pill g">done</span>
              </div>
              <div className="cin-bo-row">
                <span>{jobB}</span>
                <span className="cin-bo-pill">queued</span>
              </div>
              <div className="cin-bo-row">
                <span>Wed · service call</span>
                <span className="cin-bo-pill">queued</span>
              </div>
            </div>
            <div className="cin-bo-panel">
              <div className="cin-bo-hd">revenue</div>
              <svg viewBox="0 0 320 54" preserveAspectRatio="none" aria-hidden="true">
                <polyline
                  fill="none"
                  stroke="var(--cin-accent)"
                  strokeWidth="2"
                  points="0,46 50,40 100,42 150,26 200,30 260,14 320,8"
                />
              </svg>
              <div className="cin-bo-row">
                <span>this month</span>
                <span className="cin-bo-pill">+24%</span>
              </div>
            </div>
            <div className="cin-bo-panel">
              <div className="cin-bo-hd">assistant</div>
              <div className="cin-bo-line" style={{ width: "90%" }} />
              <div className="cin-bo-line acc" style={{ width: "52%" }} />
              <div className="cin-bo-row">
                <span>{asstQ}</span>
                <span className="cin-bo-pill g">replied</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export default Hero;
