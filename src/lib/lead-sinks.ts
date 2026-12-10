/**
 * recordLead — the one write path for public lead forms
 * (/api/intake, /api/waitlist, /api/preview-lead).
 *
 * Sinks, in order:
 *   1. Day14 store (Upstash Redis on Vercel; JSON file locally). Source of truth.
 *   2. Email alert via Resend — only when RESEND_API_KEY *and* LEAD_ALERT_TO
 *      are set. Second durable copy, lands in Jack's inbox.
 *   3. Structured console log — always when (1) didn't store the lead, so a
 *      lead is never silently dropped. NOTE: Vercel Hobby keeps runtime logs
 *      for about an hour, so this is a last resort, not storage.
 *
 * Contract: ok === true unless every *configured* durable sink failed. With
 * nothing configured the lead is logged and ok is true (stored: false).
 */

import { day14Store, StoreNotConfiguredError, type StoredEvent } from "@/lib/day14-store";

export interface LeadInput {
  kind: string;
  agent?: string | null;
  payload: Record<string, unknown>;
  /** e.g. "waitlist-submitted:jane@x.com" — repeat submissions become no-ops. */
  dedupe_key?: string;
  /** One-line subject for the alert email. */
  summary: string;
}

export interface LeadResult {
  ok: boolean;
  stored: boolean;
  duplicate: boolean;
  emailed: boolean;
  event: StoredEvent | null;
  errors: string[];
}

function alertConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.LEAD_ALERT_TO);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

async function sendAlert(input: LeadInput, eventId: string | null): Promise<void> {
  const to = (process.env.LEAD_ALERT_TO ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const from = process.env.LEAD_ALERT_FROM || "Day14 Leads <onboarding@resend.dev>";
  const json = JSON.stringify(input.payload, null, 2);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to,
      subject: `[Day14 lead] ${input.summary}`.slice(0, 200),
      text: `kind: ${input.kind}\nevent: ${eventId ?? "(not stored)"}\n\n${json}`,
      html: `<p><b>kind:</b> ${escapeHtml(input.kind)}<br><b>event:</b> ${escapeHtml(eventId ?? "(not stored)")}</p><pre>${escapeHtml(json)}</pre>`,
    }),
  });
  if (!res.ok) {
    throw new Error(`resend ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
  }
}

export async function recordLead(input: LeadInput): Promise<LeadResult> {
  const errors: string[] = [];
  let stored = false;
  let duplicate = false;
  let event: StoredEvent | null = null;
  let storeConfigured = true;

  try {
    const r = await day14Store().appendEvent({
      kind: input.kind,
      agent: input.agent ?? null,
      payload: input.payload,
      dedupe_key: input.dedupe_key ?? null,
    });
    event = r.event;
    duplicate = r.duplicate;
    stored = true;
  } catch (err) {
    if (err instanceof StoreNotConfiguredError) storeConfigured = false;
    else errors.push(`store: ${err instanceof Error ? err.message : String(err)}`);
  }

  let emailed = false;
  if (alertConfigured() && !duplicate) {
    try {
      await sendAlert(input, event?.id ?? null);
      emailed = true;
    } catch (err) {
      errors.push(`email: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (!stored) {
    // Last-resort copy in the runtime log. Includes the payload on purpose.
    console.error(
      `[lead] NOT STORED (${storeConfigured ? "store failed" : "store not configured"}) ` +
        JSON.stringify({ kind: input.kind, at: new Date().toISOString(), payload: input.payload, errors }),
    );
  }
  if (errors.length) console.error(`[lead] sink errors: ${errors.join(" | ")}`);

  const anyDurableConfigured = storeConfigured || alertConfigured();
  const ok = stored || emailed || !anyDurableConfigured;
  return { ok, stored, duplicate, emailed, event, errors };
}
