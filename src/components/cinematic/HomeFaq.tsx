import Link from "next/link";

/**
 * The four questions that decide a purchase. Answers are the same words
 * as /faq — nothing new.
 */
const QUESTIONS: Array<{ q: string; a: string }> = [
  {
    q: "Do I own the code?",
    a: "Yes. The repo is in your name on GitHub from day one. If you cancel hosting we hand you a tarball and a migration runbook so you can take it in-house or to another developer.",
  },
  {
    q: "Why not just use Jobber, Housecall Pro, or GoHighLevel?",
    a: "Because you are renting. SaaS platforms charge $69–$329/mo forever, lock you into their templates, hold your customer data, and put their branding inside your customer-facing app. Day14 builds you something that is yours — your domain, repo, database, customer relationships.",
  },
  {
    q: "What if I cancel?",
    a: "30 days notice, no annual contract. You keep the code, the domain, and the customer data. We unwire the integrations and walk you through self-hosting if you want it.",
  },
  {
    q: "What if you miss the date?",
    a: "If your Portal is not live and accepting real customer payments by end of day 14, your deposit refunds in full and you keep everything we have shipped. We carry the timeline risk so you do not.",
  },
];

export function HomeFaq() {
  return (
    <section className="cin-section cin-home-faq" aria-labelledby="faq-title">
      <h2 id="faq-title">Before you book.</h2>
      <div className="cin-detail-faqs">
        {QUESTIONS.map((item) => (
          <details key={item.q} className="cin-detail-faq">
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </div>
      <p className="cin-offer-links">
        <Link href="/faq">All the questions</Link>
        <Link href="/book">Book the 15-minute call</Link>
      </p>
    </section>
  );
}

export default HomeFaq;
