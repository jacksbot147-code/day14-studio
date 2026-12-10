#!/usr/bin/env node
/**
 * import-supabase-export.mjs — one-off: load the Supabase day14-studio export
 * (events / leads / customers JSON) into the Day14 store.
 *
 *   node scripts/import-supabase-export.mjs --dir <export-dir> [--dry-run] [--env-file .env.local]
 *
 * Store comes from KV_REST_API_URL + KV_REST_API_TOKEN (Upstash) or
 * LEAD_STORE_DIR (local file). Keeps original ids, created_at and
 * processed_at, so already-handled rows are NOT re-dispatched by the
 * events-poller. Idempotent: rows whose id already exists are skipped, so
 * it is safe to re-run. Prints counts only — never row contents.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { openStore } from "./lib/day14-store.mjs";

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const DRY = process.argv.includes("--dry-run");
const DIR = arg("dir");
if (!DIR) {
  console.error("usage: --dir <export-dir> [--dry-run] [--env-file path]");
  process.exit(2);
}

async function loadEnvFile(p) {
  if (!p) return {};
  const env = {};
  for (const line of (await fs.readFile(p, "utf8")).split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
  return env;
}

async function readRows(name) {
  try {
    return JSON.parse(await fs.readFile(path.join(DIR, `${name}.json`), "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

/** Same dedupe keys the live routes write, so a replayed webhook is still a no-op. */
function dedupeKey(ev) {
  const p = ev.payload ?? {};
  switch (ev.kind) {
    case "intake-submitted":
      return p.submission_id ? `intake-submitted:${p.submission_id}` : null;
    case "intake-received":
      return p.submission_id ? `intake-received:${p.submission_id}` : null;
    case "waitlist-submitted":
      return p.email ? `waitlist-submitted:${String(p.email).toLowerCase()}` : null;
    case "customer-reply-received":
      return p.message_id ? `customer-reply-received:${p.message_id}` : null;
    default:
      if (ev.kind.startsWith("cal-") && p.booking_uid) return `${ev.kind}:${p.booking_uid}`;
      if (ev.kind.startsWith("stripe-") && p.event_id && !ev.kind.endsWith("-FAILED")) return `${ev.kind}:${p.event_id}`;
      if (ev.kind.startsWith("marque-") && p.external_id) return `${ev.kind}:${p.external_id}`;
      return null;
  }
}

const env = { ...process.env, ...(await loadEnvFile(arg("env-file"))) };
const store = openStore(env);
if (!store) {
  console.error("No store configured (KV_REST_API_URL + KV_REST_API_TOKEN, or LEAD_STORE_DIR).");
  process.exit(1);
}

const events = (await readRows("events")).map((e) => ({
  id: e.id,
  customer_id: e.customer_id ?? null,
  agent: e.agent ?? null,
  kind: e.kind,
  payload: e.payload ?? {},
  created_at: e.created_at,
  processed_at: e.processed_at ?? null,
  processed_by: e.processed_by ?? null,
  dedupe_key: dedupeKey(e),
}));
const leads = (await readRows("leads")).map((l) => ({ ...l, payload: l.payload ?? {} }));
const customers = (await readRows("customers")).map((c) => ({ ...c, email: String(c.email).toLowerCase() }));

console.log(`export: events ${events.length}, leads ${leads.length}, customers ${customers.length} → ${store.backend}${DRY ? " (dry run)" : ""}`);
if (DRY) {
  const unprocessed = events.filter((e) => !e.processed_at).length;
  console.log(`would import; ${unprocessed} event(s) are unprocessed and would be picked up by the poller`);
  process.exit(0);
}

const tally = { events: [0, 0], leads: [0, 0], customers: [0, 0] };
for (const c of customers) tally.customers[(await store.putCustomer(c)) ? 0 : 1]++;
for (const e of events) tally.events[(await store.putEvent(e)) ? 0 : 1]++;
for (const l of leads) tally.leads[(await store.putLead(l)) ? 0 : 1]++;

for (const [k, [added, skipped]] of Object.entries(tally)) {
  console.log(`${k}: ${added} added, ${skipped} already present`);
}
console.log("store now holds:", await store.counts());
