"use client";

/**
 * Optional preview. It is not the purchase. Booking stays the one action;
 * this only shows the admin with the visitor's name on it.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { prefersReducedMotion } from "./motion";
import { encodePreview } from "@/lib/preview";

const TRADES = [
  { value: "pool route", label: "Pool service" },
  { value: "lawn crew", label: "Lawn / landscaping" },
  { value: "pressure-wash crew", label: "Pressure washing" },
  { value: "handyman shop", label: "Handyman" },
  { value: "detailing crew", label: "Mobile detailing" },
  { value: "service business", label: "Other / another trade" },
] as const;

const titleCase = (s: string) =>
  s.replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1));

export function PreviewDemo() {
  const [built, setBuilt] = useState(false);
  const [name, setName] = useState("");
  const [trade, setTrade] = useState<string>(TRADES[0].value);
  const [city, setCity] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const buildoutRef = useRef<HTMLDivElement>(null);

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
    <section id="preview" className="cin-section cin-preview" aria-labelledby="preview-title">
      <h2 id="preview-title">Optional: put your name on it.</h2>
      <p>This does not start a build. It only shows a preview.</p>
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
            Show preview
          </button>
        </div>
        <div className="cin-build-hint">
          {built && previewUrl ? (
            <>
              Preview ready.{" "}
              <a href={previewUrl} data-cta="open_preview">
                Open it
              </a>
            </>
          ) : (
            <>Type the business name, then open the preview. To start for real, book the call.</>
          )}
        </div>
      </form>

      <div className="cin-buildout" ref={buildoutRef} aria-label="Sample admin, not live numbers">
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
            <span className="cin-bo-live">sample</span>
          </div>
          <div className="cin-bo-grid">
            <div className="cin-bo-panel">
              <div className="cin-bo-hd">booking</div>
              <div className="cin-bo-line acc" />
              <div className="cin-bo-line" style={{ width: "82%" }} />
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
            </div>
            <div className="cin-bo-panel">
              <div className="cin-bo-hd">assistant</div>
              <div className="cin-bo-row">
                <span>{asstQ}</span>
                <span className="cin-bo-pill g">replied</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default PreviewDemo;
