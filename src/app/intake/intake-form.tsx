"use client";

import { useState, useEffect } from "react";
import { track } from "@/lib/analytics";

const DRAFT_KEY = "day14-intake-draft-v1";

// Simple, permissive email shape check — the real validation is server-side;
// this just catches obvious typos before a round-trip.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FormState {
  email: string;
  owner_name: string;
  company_name: string;
  city: string;
  phone: string;
  service_radius: string;
  service_description: string;
  typical_customer: string;
  pricing: string;
  current_pain: string;
  existing_website: string;
  domain: string;
  how_customers_find: string;
  contact_preference: string;
  notes: string;
}

const EMPTY: FormState = {
  email: "",
  owner_name: "",
  company_name: "",
  city: "",
  phone: "",
  service_radius: "",
  service_description: "",
  typical_customer: "",
  pricing: "",
  current_pain: "",
  existing_website: "",
  domain: "",
  how_customers_find: "",
  contact_preference: "",
  notes: "",
};

export function IntakeForm({
  sku,
  prefilledEmail,
  source = "intake-form",
}: {
  sku?: string;
  prefilledEmail?: string;
  source?: string;
}) {
  const [state, setState] = useState<FormState>(EMPTY);
  const [status, setStatus] = useState<
    "idle" | "submitting" | "saved" | "unsaved" | "error"
  >("idle");
  const [errorMessage, setErrorMessage] = useState<string>("");

  // Hydrate from localStorage (or prefilled email from query)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FormState>;
        setState((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // ignore
    }
    if (prefilledEmail) {
      setState((prev) => ({ ...prev, email: prefilledEmail }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist on change (debounced)
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(state));
      } catch {
        // ignore
      }
    }, 600);
    return () => clearTimeout(t);
  }, [state]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setState((prev) => ({ ...prev, [key]: value }));
  }

  function validate(): string | null {
    if (!state.email.trim() || !state.owner_name.trim() || !state.company_name.trim()) {
      return "Add your email, name, and business name — those three are required.";
    }
    if (!EMAIL_RE.test(state.email.trim())) {
      return "That email doesn't look right. Double-check it and try again.";
    }
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const problem = validate();
    if (problem) {
      setStatus("error");
      setErrorMessage(problem);
      return;
    }

    setStatus("submitting");
    setErrorMessage("");

    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source,
          submission_id: `web-${Date.now()}`,
          sku: sku || null,
          fields: state,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        stored?: boolean;
      } | null;

      if (!res.ok || !data?.stored) {
        setStatus("unsaved");
        return;
      }

      setStatus("saved");
      track("intake_submitted", { sku: sku ?? "none" });
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
    } catch (err) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  }

  if (status === "saved" || status === "unsaved") {
    return (
      <div role="status" aria-live="polite" className="cin-form-status">
        <div className="cin-kicker">
          {status === "saved" ? "Saved" : "Not saved"}
        </div>
        <h2>{status === "saved" ? "We have it." : "This didn’t save."}</h2>
        <p>
          {status === "saved"
            ? "Your details are stored. We’ll follow up at the email you entered."
            : (
                <>
                  Send the form again. Reach us through the{" "}
                  <a href="/book">contact form</a>.
                </>
              )}
        </p>
        {status === "unsaved" ? (
          <button type="button" className="cin-btn cin-btn-glow" onClick={() => setStatus("idle")}>
            Back to the form
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-busy={status === "submitting"}
      className="cin-form"
    >
      <Section title="You + the business" required>
        <Field
          id="intake-email"
          label="Your email"
          required
          invalid={status === "error" && (!state.email.trim() || !EMAIL_RE.test(state.email.trim()))}
          value={state.email}
          onChange={(v) => update("email", v)}
          type="email"
          autoComplete="email"
          placeholder="you@yourbusiness.com"
        />
        <Field
          id="intake-name"
          label="Your name"
          required
          invalid={status === "error" && !state.owner_name.trim()}
          value={state.owner_name}
          onChange={(v) => update("owner_name", v)}
          autoComplete="name"
          placeholder="Jane Smith"
        />
        <Field
          id="intake-company"
          label="Business name"
          required
          invalid={status === "error" && !state.company_name.trim()}
          value={state.company_name}
          onChange={(v) => update("company_name", v)}
          autoComplete="organization"
          placeholder="Smith Pool Service"
        />
        <Field
          id="intake-phone"
          label="Phone"
          value={state.phone}
          onChange={(v) => update("phone", v)}
          type="tel"
          autoComplete="tel"
          placeholder="+1 239 555 0123"
        />
        <Field
          id="intake-city"
          label="City + state"
          value={state.city}
          onChange={(v) => update("city", v)}
          autoComplete="address-level2"
          placeholder="Naples, FL"
        />
      </Section>

      <Section title="What you do">
        <Field
          id="intake-service"
          label="Service description"
          value={state.service_description}
          onChange={(v) => update("service_description", v)}
          multiline
          placeholder="What do you actually do for customers? Just 2-3 sentences."
        />
        <Field
          id="intake-radius"
          label="Service area / radius"
          value={state.service_radius}
          onChange={(v) => update("service_radius", v)}
          placeholder="15 miles from Naples"
        />
        <Field
          id="intake-customer"
          label="Typical customer"
          value={state.typical_customer}
          onChange={(v) => update("typical_customer", v)}
          placeholder="Homeowners with in-ground pools in SW Florida"
        />
        <Field
          id="intake-pricing"
          label="Pricing"
          value={state.pricing}
          onChange={(v) => update("pricing", v)}
          multiline
          placeholder="$200/mo for weekly service, $400 startup fee."
        />
      </Section>

      <Section title="Current state">
        <Field
          id="intake-website"
          label="Existing website?"
          value={state.existing_website}
          onChange={(v) => update("existing_website", v)}
          placeholder="oldsite.com — or no site yet"
        />
        <Field
          id="intake-domain"
          label="Domain you want to use"
          value={state.domain}
          onChange={(v) => update("domain", v)}
          placeholder="smithpoolservice.com"
        />
        <Field
          id="intake-find"
          label="How customers find you today"
          value={state.how_customers_find}
          onChange={(v) => update("how_customers_find", v)}
          placeholder="Word of mouth, Google Maps, Facebook neighborhood groups"
        />
        <Field
          id="intake-pain"
          label="Biggest pain point"
          value={state.current_pain}
          onChange={(v) => update("current_pain", v)}
          multiline
          placeholder="Scheduling chaos, leaks in invoicing, can't keep up with leads"
        />
      </Section>

      <Section title="Logistics">
        <Field
          id="intake-updates"
          label="How do you want updates?"
          value={state.contact_preference}
          onChange={(v) => update("contact_preference", v)}
          placeholder="Email is fine. Or text 239-555-0123 for urgent things."
        />
        <Field
          id="intake-notes"
          label="Anything else"
          value={state.notes}
          onChange={(v) => update("notes", v)}
          multiline
          placeholder="Anything we should know that doesn't fit above."
        />
      </Section>

      {status === "error" && (
        <div id="intake-error" role="alert" className="cin-form-error">
          {errorMessage || "Something went wrong."} Send the form again.
        </div>
      )}

      <div className="cin-form-actions">
        <button
          type="submit"
          disabled={status === "submitting"}
          className="cin-btn cin-btn-glow"
        >
          {status === "submitting" ? "Sending…" : "Send to Day14"}
        </button>
        <span>Draft saved in this browser. You can leave and come back.</span>
      </div>
    </form>
  );
}

function Section({
  title,
  required,
  children,
}: {
  title: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="cin-form-set">
      <legend>
        {title}
        {required ? " (required)" : ""}
      </legend>
      <div className="cin-form-grid">{children}</div>
    </fieldset>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  multiline,
  placeholder,
  required,
  invalid,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  multiline?: boolean;
  placeholder?: string;
  required?: boolean;
  invalid?: boolean;
  autoComplete?: string;
}) {
  const describedBy = invalid ? "intake-error" : undefined;
  return (
    <label className="cin-control" htmlFor={id}>
      <span>
        {label}
        {required ? <abbr title="required"> *</abbr> : null}
      </span>
      {multiline ? (
        <textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          rows={3}
          autoComplete={autoComplete}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          autoComplete={autoComplete}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        />
      )}
    </label>
  );
}
