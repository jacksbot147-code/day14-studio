/**
 * Three steps, in words. The interactive widgets lived here and competed
 * with the sentence.
 */

const STEPS = [
  {
    n: "1",
    title: "Your customers get a real site.",
    body: "On your domain. Services, pricing, and a way to reach you. Not a Facebook page.",
  },
  {
    n: "2",
    title: "Quote requests come in ready to book.",
    body: "A customer types what they need. It arrives structured, not as a voicemail.",
  },
  {
    n: "3",
    title: "The day lives on one board.",
    body: "Jobs, status, and follow-ups. You own the code, the domain, and the data.",
  },
] as const;

export function HowItWorks() {
  return (
    <section id="system" className="cin-section cin-steps" aria-labelledby="steps-title">
      <h2 id="steps-title">How it works.</h2>
      <ol className="cin-step-list">
        {STEPS.map((step) => (
          <li key={step.n}>
            <span>{step.n}</span>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default HowItWorks;
