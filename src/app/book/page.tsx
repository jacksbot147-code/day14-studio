import { CanvasField } from "@/components/cinematic/CanvasField";
import { Nav } from "@/components/cinematic/Nav";
import { SiteFooter } from "@/components/cinematic/SiteFooter";
import { Reveal } from "@/components/cinematic/Reveal";
import { IntakeForm } from "@/app/intake/intake-form";

export const metadata = {
  title: "Book a call",
  description:
    "Tell us about your business. This form is how you book a Day14 build.",
  alternates: { canonical: "/book" },
  openGraph: { url: "/book" },
};

/**
 * /book is the intake form. A live scheduler can be switched on later via
 * EXTERNAL_BOOKING_URL in src/lib/site.ts; this page stays the form.
 */
export default function BookPage() {
  return (
    <div className="cinematic" id="top">
      <CanvasField />
      <Nav linkBase="/" />

      <main id="main" className="cin-detail">
        <header className="cin-detail-hero">
          <Reveal as="div" className="cin-kicker">
            Book a build
          </Reveal>
          <Reveal as="h1" delayStep={1} className="cin-detail-h1">
            Tell us about the business.
          </Reveal>
          <Reveal as="p" delayStep={2} className="cin-detail-lede">
            This form is how you book. Email, your name, and the business name
            are required. The rest can wait.
          </Reveal>
        </header>

        <section className="cin-detail-block">
          <IntakeForm source="book-page" />
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
