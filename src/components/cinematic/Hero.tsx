/**
 * First screen. The photograph sits beside the words, not under them,
 * so the sentence can be read in one glance.
 */

import Image from "next/image";
import { SITE, bookingLink } from "@/lib/site";

export function Hero() {
  return (
    <header id="cin-hero" className="cin-hero">
      <div className="cin-hero-copy">
        <p className="cin-status">
          <span className="cin-dot" aria-hidden="true" />
          <span>Built by Jack · {SITE.location}</span>
        </p>
        <h1>Software for your service business. You own it.</h1>
        <p className="cin-hero-lede">
          Jack builds the site, booking, customer portal, payments, and back
          office. Live in 14 days — or your deposit refunds in full. He runs
          Splash Jacks Pools on this same system.
        </p>
        <div className="cin-hero-actions">
          <a {...bookingLink()} className="cin-btn cin-btn-glow" data-cta="book_hero">
            Book a 15-minute call
          </a>
        </div>
      </div>
      <figure className="cin-hero-frame">
        <Image
          src="/images/landing/hero-ambient.png"
          alt="A dark structure at night, crossed by one ember line of light."
          fill
          priority
          sizes="(max-width: 800px) 100vw, 46vw"
          quality={70}
          className="cin-hero-img"
        />
      </figure>
    </header>
  );
}

export default Hero;
