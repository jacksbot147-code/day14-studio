import { STARTING_PRICE_LABEL } from "@/lib/site";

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
    term: "If we miss",
    detail: "Launch by Day 14 or your deposit refunds in full.",
  },
];

export function OfferFacts() {
  return (
    <section className="cin-offer" aria-labelledby="offer-title">
      <h2 id="offer-title">What you get.</h2>
      <dl className="cin-offer-list">
        {FACTS.map((fact) => (
          <div key={fact.term}>
            <dt>{fact.term}</dt>
            <dd>{fact.detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default OfferFacts;
