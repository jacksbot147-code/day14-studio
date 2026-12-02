/**
 * cinematic/HowItWorks — the "See it work" / How-it-works section (task 4/8).
 *
 * Port of the locked prototype's `#system` section: a centered head followed by
 * three alternating feature rows (copy ⇄ widget, the middle row reversed), each
 * pairing a line of copy with a REAL interactive widget:
 *
 *   01 / front door  → <BeforeAfter/>  draggable + keyboard before/after slider
 *   02 / booking     → <QuoteIntake/>  parse-a-request widget (labelled demo)
 *   03 / back office → <JobBoard/>     staggered reveal (field-service example)
 *
 * Rows reveal with the cinematic <Reveal> primitive (copy first, widget on a
 * one-step delay). The widgets are client components; this section is a server
 * component that just lays them out. The `id="system"` anchor matches the nav
 * link from the prototype ("How it works").
 */

import { Reveal } from "./Reveal";
import { BeforeAfter } from "./BeforeAfter";
import { QuoteIntake } from "./QuoteIntake";
import { JobBoard } from "./JobBoard";

export function HowItWorks() {
  return (
    <section id="system" className="cin-section">
      <div className="cin-sys-head">
        <Reveal as="div" className="cin-kicker">
          How it works
        </Reveal>
        <Reveal as="h2" delayStep={1} className="cin-h2">
          Three steps. Then it is yours.
        </Reveal>
      </div>

      {/* 01 — front door */}
      <div className="cin-frow">
        <Reveal className="cin-ftext">
          <div className="cin-ftext-n cin-mono">Step 1</div>
          <h3>Your customers get a real site.</h3>
          <p>
            On your domain, not a Facebook page. Drag the example to see before
            and after.
          </p>
        </Reveal>
        <Reveal delayStep={1}>
          <BeforeAfter />
        </Reveal>
      </div>

      {/* 02 — booking (reversed: widget left, copy right on desktop) */}
      <div className="cin-frow cin-frow-rev">
        <Reveal className="cin-ftext">
          <div className="cin-ftext-n cin-mono">Step 2</div>
          <h3>Quote requests come in ready to book.</h3>
          <p>
            A customer types what they need. It arrives structured, not as a
            voicemail. Try it with your trade.
          </p>
        </Reveal>
        <Reveal delayStep={1}>
          <QuoteIntake />
        </Reveal>
      </div>

      {/* 03 — back office */}
      <div className="cin-frow">
        <Reveal className="cin-ftext">
          <div className="cin-ftext-n cin-mono">Step 3</div>
          <h3>The day lives on one board.</h3>
          <p>
            Jobs, status, and follow-ups. This example is a field-service day.
            Membership and food businesses use the same board.
          </p>
        </Reveal>
        <Reveal delayStep={1}>
          <JobBoard />
        </Reveal>
      </div>
    </section>
  );
}

export default HowItWorks;
