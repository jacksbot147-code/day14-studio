/**
 * /api/waitlist — Day14 OS pivot-day waitlist endpoint.
 *
 * POST { email } → records the signup. Behaviors, in order:
 *   1. Basic email validation (regex). Bad email → 400.
 *   2. Rate-limit by IP — 5 requests per minute, in-memory counter.
 *      Hot reloads in dev will clear the counter; that's fine.
 *   3. recordLead → Day14 store event (kind `waitlist-submitted`) + optional email alert.
 *      Idempotent — same email twice is a no-op, no duplicate row.
 *      All configured sinks failing → 500; nothing configured → logged, 200.
 *   4. If MAILERLITE_API_KEY is configured, also POST to MailerLite.
 *      Idempotent there too (MailerLite returns 200 on re-subscribe).
 *
 * Returns:
 *   200 { ok: true, alreadyOnList?: boolean }   on success
 *   400 { ok: false, error: "invalid email" }
 *   429 { ok: false, error: "rate limited" }
 *   500 { ok: false, error: "..." }             on write / config failure
 *
 * Production env: KV_REST_API_URL + KV_REST_API_TOKEN (Upstash); optional RESEND_API_KEY + LEAD_ALERT_TO.
 * Optional mirror: MAILERLITE_API_KEY, MAILERLITE_DAY14_OS_GROUP_ID.
 */

import { NextRequest, NextResponse } from "next/server";
import { subscribe } from "@/lib/mailerlite";
import { recordLead } from "@/lib/lead-sinks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Same regex used by /api/subscribe — keep them in sync.
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const EVENT_KIND = "waitlist-submitted";

// ---------- in-memory rate limit ---------------------------------------------

interface Bucket {
  windowStart: number;
  count: number;
}

const RATE_BUCKETS = new Map<string, Bucket>();
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 5;

function rateLimited(ip: string, now: number): boolean {
  const b = RATE_BUCKETS.get(ip);
  if (!b || now - b.windowStart > RATE_WINDOW_MS) {
    RATE_BUCKETS.set(ip, { windowStart: now, count: 1 });
    return false;
  }
  b.count++;
  if (b.count > RATE_LIMIT) return true;
  return false;
}

function clientIp(req: NextRequest): string {
  // x-forwarded-for is set by Vercel; first hop is the client.
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0];
    if (first) return first.trim();
  }
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  return "unknown";
}

// ---------- lead writer ------------------------------------------------------

/**
 * Record the email once. A repeat (same normalized email) is a no-op and
 * returns alreadyOnList: true, via the store's dedupe key.
 */
async function recordWaitlist(email: string, source: string) {
  const normalized = email.toLowerCase().trim();
  return recordLead({
    kind: EVENT_KIND,
    dedupe_key: `${EVENT_KIND}:${normalized}`,
    summary: `Waitlist: ${normalized}`,
    payload: { email: normalized, ts: new Date().toISOString(), source },
  });
}

// ---------- POST handler -----------------------------------------------------

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (rateLimited(ip, Date.now())) {
    return NextResponse.json(
      { ok: false, error: "rate limited" },
      { status: 429 },
    );
  }

  let email = "";
  let source = "day14-os-landing";

  const ct = req.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    try {
      const body = (await req.json()) as { email?: string; source?: string };
      email = String(body.email ?? "").trim();
      if (body.source) source = String(body.source);
    } catch {
      return NextResponse.json(
        { ok: false, error: "invalid body" },
        { status: 400 },
      );
    }
  } else {
    const form = await req.formData();
    email = String(form.get("email") ?? "").trim();
    const s = form.get("source");
    if (s) source = String(s);
  }

  if (!email || !EMAIL_RE.test(email) || email.length > 254) {
    return NextResponse.json(
      { ok: false, error: "invalid email" },
      { status: 400 },
    );
  }

  const result = await recordWaitlist(email, source);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: "write failed" },
      { status: 500 },
    );
  }
  const alreadyOnList = result.duplicate;

  // Best-effort MailerLite mirror. Failure here doesn't fail the
  // request — the Day14 store is the source of truth.
  if (process.env.MAILERLITE_API_KEY) {
    try {
      await subscribe({
        email,
        source,
        groupId: process.env.MAILERLITE_DAY14_OS_GROUP_ID,
      });
    } catch {
      // Swallow; recordLead already succeeded, that's the contract.
    }
  }

  return NextResponse.json({ ok: true, alreadyOnList }, { status: 200 });
}
