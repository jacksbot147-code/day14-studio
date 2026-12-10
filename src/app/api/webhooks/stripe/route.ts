/**
 * Stripe webhook handler — day14.us/api/webhooks/stripe
 *
 * Receives Stripe events, verifies signature, dispatches to downstream
 * handlers. Implementation of the `vercel-route-stripe-webhook` skill.
 *
 * Built on createWebhookHandler (src/lib/webhook-handler.ts):
 *   - signature verification preserved exactly (stripe.webhooks.constructEvent)
 *   - zod-validated payload shape
 *   - file-backed idempotency on Stripe event.id (plus the existing
 *     dedupe-key check inside the handler)
 *
 * NEVER use the anon key here — we need service-role to bypass RLS.
 */

import Stripe from "stripe";
import { NextRequest } from "next/server";
import { z } from "zod";
import { day14Store, type Day14Store } from "@/lib/day14-store";
import { createWebhookHandler } from "@/lib/webhook-handler";
import {
  initializeDossier,
  computeSlug,
  type Sku,
  type Vertical,
} from "@/lib/dossier";
import { logSkillInvocation, logError } from "@/lib/work-register";
import { dispatch } from "@/lib/dispatch";

export const runtime = "nodejs"; // signature verification needs raw body
export const dynamic = "force-dynamic";

function stripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY not set");
  return new Stripe(key, { apiVersion: "2025-02-24.acacia" });
}

// Loose shape check over the verified Stripe event — constructEvent already
// guarantees authenticity; this guards the fields the handlers rely on.
const stripeEventSchema = z.looseObject({
  id: z.string(),
  type: z.string(),
  livemode: z.boolean(),
  created: z.number(),
});

export const POST = createWebhookHandler<typeof stripeEventSchema, Stripe.Event, NextRequest>({
  source: "stripe",

  verify: (req, body) => {
    const sig = req.headers.get("stripe-signature");
    if (!sig) {
      return {
        ok: false,
        response: new Response("Missing stripe-signature header", { status: 401 }),
      };
    }

    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return {
        ok: false,
        response: new Response("STRIPE_WEBHOOK_SECRET not configured", {
          status: 500,
        }),
      };
    }

    const stripe = stripeClient();
    try {
      const event = stripe.webhooks.constructEvent(body, sig, webhookSecret);
      return { ok: true, context: event };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown signature error";
      console.error("[stripe-webhook] Signature verification failed:", msg);
      return {
        ok: false,
        response: new Response(`Webhook signature error: ${msg}`, { status: 401 }),
      };
    }
  },

  parse: (_req, _body, event) => ({ ok: true, payload: event }),

  schema: stripeEventSchema,

  eventId: (_payload, event) => event.id,

  handle: async ({ verified: event }) => {
    const store = day14Store();

    // Idempotency (second layer) — Day14 store dedupe key
    const dedupeKey = `stripe-${event.type}:${event.id}`;
    if (await store.findEventByDedupeKey(dedupeKey)) {
      console.log(`[stripe-webhook] Duplicate event ${event.id}, skipping`);
      return new Response(JSON.stringify({ received: true, duplicate: true }), {
        headers: { "content-type": "application/json" },
      });
    }

    // Dispatch
    try {
      switch (event.type) {
        case "checkout.session.completed":
          await handleCheckoutCompleted(event, store);
          break;
        case "payment_intent.succeeded":
          await handlePaymentSucceeded(event, store);
          break;
        case "payment_intent.payment_failed":
          await handlePaymentFailed(event, store);
          break;
        case "charge.refunded":
          await handleRefund(event, store);
          break;
        case "customer.subscription.deleted":
          await handleSubscriptionCanceled(event, store);
          break;
        default:
          console.log(`[stripe-webhook] Unhandled event: ${event.type}`);
      }

      // Record the event (after handler success)
      await store.appendEvent({
        kind: `stripe-${event.type}`,
        dedupe_key: dedupeKey,
        payload: {
          event_id: event.id,
          type: event.type,
          livemode: event.livemode,
          created: event.created,
        },
      });

      // Funnel into the unified dispatcher — telemetry + cross-cutting skills.
      //    The dispatcher's source_routes map knows which skill to invoke for each event type.
      //    Best-effort: dispatch failures don't fail the webhook.
      try {
        await dispatch({
          source: "stripe-webhook",
          type: event.type,
          context: `stripe-${event.id}`,
          intentText: event.type,
          payload: { event_id: event.id, livemode: event.livemode },
        });
      } catch (dispatchErr) {
        await logError("stripe-webhook", dispatchErr, `stripe-${event.id}`, "dispatch failed");
      }

      return new Response(JSON.stringify({ received: true }), {
        headers: { "content-type": "application/json" },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Handler error";
      await logError("stripe-webhook", err, `stripe-${event.id}`, `handler failed for ${event.type}`);

      // Record the failure so we can replay manually
      await store.appendEvent({
        kind: `stripe-${event.type}-FAILED`,
        payload: {
          event_id: event.id,
          type: event.type,
          error: msg,
        },
      });

      return new Response(`Handler error: ${msg}`, { status: 500 });
    }
  },
});

// ============================================================
// Per-event handlers
// ============================================================

async function handleCheckoutCompleted(
  event: Stripe.Event,
  store: Day14Store
) {
  const session = event.data.object as Stripe.Checkout.Session;

  const email =
    session.customer_details?.email ?? session.customer_email ?? null;
  const name = session.customer_details?.name ?? "Unknown Customer";
  const phone = session.customer_details?.phone ?? undefined;
  const sku = (session.metadata?.sku ?? "site") as Sku;
  const vertical = session.metadata?.vertical as Vertical | undefined;
  const amount = (session.amount_total ?? 0) / 100;

  if (!email) {
    console.error("[stripe-webhook] checkout.session.completed has no email");
    return;
  }

  // 1. Check if we already have a customers row for this email
  const existingCustomer = await store.findCustomerByEmail(email);

  let slug: string;
  let customerId: string;

  if (existingCustomer) {
    slug = existingCustomer.slug;
    customerId = existingCustomer.id;
    // Update existing row with payment info
    await store.updateCustomer(customerId, {
      deposit_paid_at: new Date().toISOString(),
    });
  } else {
    // New customer — compute unique slug + insert row
    slug = await computeSlug(name);
    let inserted;
    try {
      inserted = await store.insertCustomer({
        slug,
        company_name: name,
        email,
        phone,
        sku,
        vertical,
        status: "awaiting-intake",
        deposit_paid_at: new Date().toISOString(),
      });
    } catch (insertErr) {
      throw new Error(
        `Failed to insert customer: ${insertErr instanceof Error ? insertErr.message : String(insertErr)}`
      );
    }
    customerId = inserted.id;
  }

  // 2. Initialize the dossier folder (idempotent)
  const dossierResult = await initializeDossier({
    slug,
    company_name: name,
    email,
    phone,
    sku,
    vertical,
    deposit_amount: amount,
  });
  await logSkillInvocation(
    "dossier-folder-initializer",
    `customer-${slug}`,
    slug
  );

  // 3. Append a customer-deposit-paid event
  await store.appendEvent({
    customer_id: customerId,
    kind: "customer-deposit-paid",
    payload: {
      stripe_session_id: session.id,
      sku,
      amount,
      dossier_path: dossierResult.path,
      dossier_newly_created: dossierResult.created,
    },
  });

  console.log(
    `[stripe-webhook] Deposit processed: ${name} (${slug}) for ${sku} at $${amount}`
  );
}

async function handlePaymentSucceeded(
  event: Stripe.Event,
  store: Day14Store
) {
  // payment_intent.succeeded often duplicates checkout.session.completed
  // for Payment Link flows. Log but don't double-process the dossier.
  const intent = event.data.object as Stripe.PaymentIntent;
  console.log(
    `[stripe-webhook] payment_intent.succeeded: ${intent.id} (${(intent.amount ?? 0) / 100})`
  );
}

async function handlePaymentFailed(
  event: Stripe.Event,
  store: Day14Store
) {
  const intent = event.data.object as Stripe.PaymentIntent;
  const email = intent.receipt_email ?? "unknown@unknown";
  const reason = intent.last_payment_error?.message ?? "Unknown failure";

  await store.appendEvent({
    kind: "stripe-payment-failed",
    payload: {
      intent_id: intent.id,
      email,
      reason,
      amount: (intent.amount ?? 0) / 100,
    },
  });

  console.log(`[stripe-webhook] Payment failed: ${email} — ${reason}`);
}

async function handleRefund(
  event: Stripe.Event,
  store: Day14Store
) {
  const charge = event.data.object as Stripe.Charge;
  const customerEmail = charge.billing_details?.email;

  if (!customerEmail) {
    console.error("[stripe-webhook] refund event has no email");
    return;
  }

  const customer = await store.findCustomerByEmail(customerEmail);

  if (!customer) {
    console.error(`[stripe-webhook] refund for unknown customer: ${customerEmail}`);
    return;
  }

  await store.updateCustomer(customer.id, {
      status: "refunded",
      notes: `Refunded on ${new Date().toISOString()} via Stripe charge ${charge.id}`,
    });

  await store.appendEvent({
    customer_id: customer.id,
    kind: "customer-refunded",
    payload: {
      stripe_charge_id: charge.id,
      amount_refunded: (charge.amount_refunded ?? 0) / 100,
    },
  });

  console.log(`[stripe-webhook] Refund processed: ${customer.slug}`);
}

async function handleSubscriptionCanceled(
  event: Stripe.Event,
  store: Day14Store
) {
  const sub = event.data.object as Stripe.Subscription;
  const customerId = sub.customer as string;

  // Look up the email via Stripe Customer object
  const stripe = stripeClient();
  const stripeCustomer = await stripe.customers.retrieve(customerId);
  if (stripeCustomer.deleted) return;

  const email = stripeCustomer.email;
  if (!email) return;

  const customer = await store.findCustomerByEmail(email);

  if (!customer) return;

  await store.updateCustomer(customer.id, {
      status: "archived",
      notes: `Subscription canceled on ${new Date().toISOString()}`,
    });

  await store.appendEvent({
    customer_id: customer.id,
    kind: "subscription-canceled",
    payload: { subscription_id: sub.id },
  });

  console.log(`[stripe-webhook] Subscription canceled: ${customer.slug}`);
}
