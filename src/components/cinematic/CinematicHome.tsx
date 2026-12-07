/**
 * Homepage. Six beats, then the footer:
 * what it is → what you get → proof → three steps → questions → price.
 */

import { CanvasField } from "./CanvasField";
import { Nav } from "./Nav";
import { Hero } from "./Hero";
import { OfferFacts } from "./OfferFacts";
import { Proof } from "./Proof";
import { HowItWorks } from "./HowItWorks";
import { HomeFaq } from "./HomeFaq";
import { Pricing } from "./Pricing";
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
        <HomeFaq />
        <Pricing links={getPaymentLinks()} />
      </main>
      <SiteFooter />
    </div>
  );
}

export default CinematicHome;
