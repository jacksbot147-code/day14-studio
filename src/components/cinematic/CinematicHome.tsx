/**
 * Homepage flow:
 * what this is → what you get → proof → three steps →
 * the questions that block a yes → price → book.
 * GEO stays as one line after the price, not a second pitch.
 */

import { CanvasField } from "./CanvasField";
import { Nav } from "./Nav";
import { Hero } from "./Hero";
import { OfferFacts } from "./OfferFacts";
import { Proof } from "./Proof";
import { HowItWorks } from "./HowItWorks";
import { PreviewDemo } from "./PreviewDemo";
import { HomeFaq } from "./HomeFaq";
import { Pricing } from "./Pricing";
import { GeoCallout } from "./GeoCallout";
import { ClosingCTA } from "./ClosingCTA";
import { SiteFooter } from "./SiteFooter";
import { getPaymentLinks } from "@/lib/payment-links";

export function CinematicHome() {
  return (
    <div className="cinematic" id="top">
      <CanvasField />
      <Nav />
      <main id="main">
        <Hero />
        <OfferFacts />
        <Proof />
        <HowItWorks />
        <PreviewDemo />
        <HomeFaq />
        <Pricing links={getPaymentLinks()} />
        <GeoCallout />
        <ClosingCTA />
      </main>
      <SiteFooter />
    </div>
  );
}

export default CinematicHome;
