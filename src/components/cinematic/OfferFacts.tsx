import Link from "next/link";
import { PITCH, SITE, STARTING_PRICE_LABEL } from "@/lib/site";

/**
 * A scannable definition of the offer, built only from copy already on the
 * site: the homepage description, the pitch, the refund-policy summary, and
 * the starting price from pricing.ts.
 *
 * The public site does not describe a luxury-realtor or listing-site product.
 * This block says what Day14 actually sells.
 */
const FACTS: Array<{ term: string; detail: string }> = [
  {
    term: "What you get",
    detail:
      "A marketing site, online booking, a customer portal, payments, scheduling, an admin app, and an AI assistant.",
  },
  {
    term: "Who it’s for",
    detail:
      "Service businesses — pool routes, lawn crews, cleaning companies, HVAC shops, salons, restaurants. Mobile-service, membership, and food businesses use the same system.",
  },
  {
    term: "Price",
    detail: `Builds from ${STARTING_PRICE_LABEL}. The tiers are fixed and listed on the pricing page.`,
  },
  {
    term: "What you own",
    detail: "You own the code, the domain, and the data. Not a SaaS subscription.",
  },
  {
    term: "If we miss",
    detail: "Launch by Day 14 or your deposit refunds in full.",
  },
  {
    term: "Where",
    detail: `${PITCH.founderAngle} Based in ${SITE.location}.`,
  },
];

export function OfferFacts() {
  return (
    <section className="cin-offer" aria-labelledby="offer-title">
      <h2 id="offer-title">The offer, in one pass.</h2>
      <dl className="cin-offer-list">
        {FACTS.map((fact) => (
          <div key={fact.term}>
            <dt>{fact.term}</dt>
            <dd>{fact.detail}</dd>
          </div>
        ))}
      </dl>
      <p className="cin-offer-links">
        <Link href="/pricing">See the tiers</Link>
        <Link href="/refunds">Read the refund promise</Link>
        <Link href="/process">See the 14 days</Link>
      </p>
    </section>
  );
}

export default OfferFacts;
