"use client";

/**
 * First screen. One sentence for what this is, who it's for, why Jack,
 * and one action. The name/trade preview lives further down the page.
 */

import Image from "next/image";
import { SITE } from "@/lib/site";

export function Hero() {
  return (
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
          <span>Built by Jack · {SITE.location} · you own the code</span>
        </div>

        <h1>Software for your service business. You own it.</h1>

        <p className="cin-hero-lede">
          Jack builds the site, booking, customer portal, payments, and back
          office. Live in 14 days — or your deposit refunds in full. He runs
          Splash Jacks Pools on this same system.
        </p>

        <div className="cin-hero-actions">
          <a href="/book" className="cin-btn cin-btn-glow" data-cta="book_hero">
            Book a 15-minute call
          </a>
        </div>
      </div>
    </header>
  );
}

export default Hero;
