/**
 * Cal.com webhook handler — day14.us/api/webhooks/cal
 *
 * Receives Cal.com booking events: created, rescheduled, canceled, meeting-ended.
 * MEETING_ENDED is the trigger to start the 14-day build clock.
 *
 * Implementation of the `vercel-route-cal-com-webhook` skill.
 *
 * Built on createWebhookHandler (src/lib/webhook-handler.ts): HMAC
 * verification preserved exactly; zod-validated payload; file-backed
 * idempotency on triggerEvent + booking uid (plus the existing
 * dedupe-key check inside the handler).
 */

import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { day14Store } from "@/lib/day14-store";
import { createWebhookHandler } from "@/lib/webhook-handler";
import { logError } from "@/lib/work-register";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const calEventSchema = z.looseObject({
  // Kept as string (not enum) so trigger types beyond the four we handle
  // are still acknowledged + recorded, exactly as before
  triggerEvent: z.string(),
  createdAt: z.string().optional(),
  payload: z.looseObject({
    uid: z.string().optional(),
    bookingId: z.number().optional(),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
    attendees: z
      .array(
        z.looseObject({
          email: z.string().optional(),
          name: z.string().optional(),
          timeZone: z.string().optional(),
        })
      )
      .optional(),
    cancellationReason: z.string().optional(),
  }),
});

export const POST = createWebhookHandler<typeof calEventSchema, null, NextRequest>({
  source: "cal",

  verify: (req, body) => {
    const sig = req.headers.get("x-cal-signature-256");
    const secret = process.env.CAL_WEBHOOK_SECRET;
    if (!sig || !secret) {
      return {
        ok: false,
        response: new Response("Missing signature or secret", { status: 401 }),
      };
    }

    const expected = crypto
      .createHmac("sha256", secret)
      .update(body)
      .digest("hex");

    if (!safeEqual(sig, expected)) {
      return { ok: false, response: new Response("Invalid signature", { status: 401 }) };
    }

    return { ok: true, context: null };
  },

  parse: (_req, body) => {
    try {
      return { ok: true, payload: JSON.parse(body) };
    } catch {
      return { ok: false, response: new Response("Invalid JSON", { status: 400 }) };
    }
  },

  schema: calEventSchema,

  // Cal.com sends a unique uid per booking; pair it with the trigger so
  // distinct lifecycle events for the same booking aren't deduped together
  eventId: (event) =>
    `${event.triggerEvent}:${event.payload.uid ?? String(event.payload.bookingId ?? "unknown")}`,

  handle: async ({ payload: event }) => {
    const store = day14Store();
    const kind = `cal-${event.triggerEvent.toLowerCase()}`;

    // Idempotency (second layer) — Day14 store dedupe key
    const bookingUid =
      event.payload.uid ?? String(event.payload.bookingId ?? "unknown");
    const dedupeKey = `${kind}:${bookingUid}`;
    if (await store.findEventByDedupeKey(dedupeKey)) {
      return Response.json({ received: true, duplicate: true });
    }

    // Identify customer by attendee email
    const attendeeEmail = event.payload.attendees?.[0]?.email?.toLowerCase();
    if (!attendeeEmail) {
      console.warn("[cal-webhook] Event has no attendee email");
      return Response.json({ received: true, warning: "no_attendee_email" });
    }

    const customer = await store.findCustomerByEmail(attendeeEmail);

    let customer_id: string | null = null;
    let slug: string | null = null;

    if (customer) {
      customer_id = customer.id;
      slug = customer.slug;

      // Per-event-type handler
      switch (event.triggerEvent) {
        case "BOOKING_CREATED":
        case "BOOKING_RESCHEDULED":
          await store.updateCustomer(customer_id, {
            kickoff_call_at: event.payload.startTime,
          });
          break;

        case "BOOKING_CANCELLED":
          await store.updateCustomer(customer_id, {
            kickoff_call_at: null,
            notes: `Kickoff cancelled at ${new Date().toISOString()}: ${event.payload.cancellationReason ?? "no reason given"}`,
          });
          break;

        case "MEETING_ENDED":
          // THIS is the build-clock start trigger.
          // Only fires if customer has done intake (otherwise still awaiting-intake)
          if (customer.status === "building") {
            await store.updateCustomer(customer_id, {
              notes: `Kickoff complete; 14-day clock started ${new Date().toISOString()}`,
            });
          } else if (customer.status === "awaiting-intake") {
            // Intake somehow didn't fire first; still mark kickoff done
            await store.updateCustomer(customer_id, {
              notes: `Kickoff complete BEFORE intake (anomaly); awaiting intake submission`,
            });
          }
          break;
      }
    } else {
      console.log(
        `[cal-webhook] Event for unknown attendee: ${attendeeEmail} (${event.triggerEvent})`
      );
    }

    // Append event
    await store.appendEvent({
      customer_id,
      kind,
      dedupe_key: dedupeKey,
      payload: {
        booking_uid: bookingUid,
        trigger: event.triggerEvent,
        attendee_email: attendeeEmail,
        start_time: event.payload.startTime,
        end_time: event.payload.endTime,
        slug,
      },
    });

    // Funnel into unified dispatcher
    try {
      const { dispatch } = await import("@/lib/dispatch");
      await dispatch({
        source: "cal-webhook",
        type: event.triggerEvent,
        context: `cal-${event.payload?.uid ?? Date.now()}`,
        customer_slug: slug ?? undefined,
        intentText: event.triggerEvent,
        payload: { uid: event.payload?.uid, attendee_email: attendeeEmail },
      });
    } catch (dispatchErr) {
      await logError("cal-webhook", dispatchErr, `cal-${bookingUid}`, "dispatch failed");
    }

    return Response.json({
      received: true,
      customer_slug: slug,
      trigger: event.triggerEvent,
    });
  },
});

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}
