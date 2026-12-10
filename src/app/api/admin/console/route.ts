import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { loadEmpireState } from "@/lib/admin-state";
import { requireAdmin } from "@/lib/require-admin";
import { day14Store, storeConfigured } from "@/lib/day14-store";

/**
 * /api/admin/console — the API behind the Console page (see
 * docs/admin-console-spec.md).
 *
 * GET  → runtime vitals + the last 15 console-prompt exchanges.
 * POST → { text } → append a `console-prompt` event to the Day14 store.
 *        The mini's events-poller picks it up (≤10s), runs it through
 *        bot-brain's processIncomingMessage (the same brain Telegram
 *        uses), and writes the reply back onto the event.
 *
 * Transport is the Day14 store (Upstash Redis; was Supabase) so the console
 * works identically from the hosted Vercel admin and the mini's localhost.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHARED = path.join(homedir(), "Documents", "businesses", "_shared");
const PROMPT_MAX = 2000;

interface Vital {
  name: string;
  age_s: number | null;
  status: "green" | "red" | "unknown";
}

/** Heartbeats from the local filesystem when we ARE the runtime box,
 *  otherwise from the synced empire-state snapshot. */
async function readVitals(): Promise<{ source: string; vitals: Vital[] }> {
  const pollerDir = path.join(SHARED, "poller");
  if (existsSync(pollerDir)) {
    const names = ["growth-watcher", "telegram-poller", "events-poller"];
    const vitals: Vital[] = names.map((name) => {
      const f = path.join(pollerDir, `${name}-heartbeat.log`);
      if (!existsSync(f)) return { name, age_s: null, status: "red" };
      const age = Math.max(0, Math.round((Date.now() - statSync(f).mtimeMs) / 1000));
      return { name, age_s: age, status: age < 300 ? "green" : "red" };
    });
    return { source: "local", vitals };
  }
  // Hosted: fall back to the synced snapshot.
  try {
    const state = await loadEmpireState();
    const vitals: Vital[] = (state.heartbeats ?? []).slice(0, 8).map((hb) => ({
      name: hb.name,
      age_s: Number.isFinite(hb.ageMin) ? Math.round(hb.ageMin * 60) : null,
      status: hb.status === "healthy" ? "green" : hb.status === "error" ? "red" : "unknown",
    }));
    return { source: "synced-snapshot", vitals };
  } catch {
    return { source: "unavailable", vitals: [] };
  }
}

async function readWorkRegisterTail(): Promise<string[]> {
  const f = path.join(SHARED, "growth", "work-register.jsonl");
  if (!existsSync(f)) return [];
  try {
    const raw = await fs.readFile(f, "utf8");
    return raw.trim().split("\n").slice(-8).reverse();
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const unauthorized = await requireAdmin(req);
  if (unauthorized) return unauthorized;

  const { source, vitals } = await readVitals();
  const register = await readWorkRegisterTail();

  let thread: unknown[] = [];
  let storeOk = false;
  let storeError: string | null = null;
  if (storeConfigured()) {
    try {
      const rows = await day14Store().listEvents({ kind: "console-prompt", limit: 15 });
      thread = rows.map(({ id, created_at, payload, processed_at, processed_by }) => ({
        id,
        created_at,
        payload,
        processed_at,
        processed_by,
      }));
      storeOk = true;
    } catch (err) {
      storeError = err instanceof Error ? err.message : String(err);
    }
  } else {
    storeError = "env missing";
  }

  return NextResponse.json({
    ok: true,
    vitals_source: source,
    vitals,
    register,
    store: storeOk,
    store_error: storeError,
    thread,
  });
}

export async function POST(req: NextRequest) {
  const unauthorized = await requireAdmin(req);
  if (unauthorized) return unauthorized;

  if (!storeConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Day14 store env missing — console transport unavailable here" },
      { status: 503 }
    );
  }

  let text = "";
  try {
    const body = (await req.json()) as { text?: string };
    text = (body.text ?? "").trim();
  } catch {
    /* falls through to validation */
  }
  if (!text) {
    return NextResponse.json({ ok: false, error: "empty prompt" }, { status: 400 });
  }
  if (text.length > PROMPT_MAX) {
    return NextResponse.json({ ok: false, error: `prompt over ${PROMPT_MAX} chars` }, { status: 400 });
  }

  try {
    const { event } = await day14Store().appendEvent({
      kind: "console-prompt",
      payload: { text, from: "admin-console", sent_at: new Date().toISOString() },
    });
    return NextResponse.json({ ok: true, id: event.id });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "store write failed", detail: (err instanceof Error ? err.message : String(err)).slice(0, 200) },
      { status: 502 }
    );
  }
}
