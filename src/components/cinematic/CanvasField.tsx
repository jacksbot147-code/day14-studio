"use client";

/**
 * A thin reading-progress mark. The particle field, orbs, grain, and cursor
 * glow used to sit behind every page and made the type harder to read.
 * CTA clicks are still counted.
 */

import { useEffect, useRef } from "react";
import { track } from "@/lib/analytics";

export function CanvasField() {
  const progRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onProgress = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const pct = max > 0 ? (window.scrollY / max) * 100 : 0;
      if (progRef.current) progRef.current.style.width = `${pct}%`;
    };
    window.addEventListener("scroll", onProgress, { passive: true });
    onProgress();

    const onCtaClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.(
        "[data-cta]",
      ) as HTMLElement | null;
      if (!el) return;
      track("cta_click", {
        cta: el.dataset.cta ?? "unknown",
        href: el.getAttribute("href") ?? "",
      });
    };
    document.addEventListener("click", onCtaClick);

    return () => {
      window.removeEventListener("scroll", onProgress);
      document.removeEventListener("click", onCtaClick);
    };
  }, []);

  return <div ref={progRef} className="cin-prog" aria-hidden="true" />;
}

export default CanvasField;
