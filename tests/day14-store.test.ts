/**
 * Day14 store + lead forms, with no Supabase.
 *
 * Runs every public lead route against (a) the JSON-file backend and (b) the
 * Upstash REST backend, the latter via an in-memory fake of the Redis REST
 * API (global fetch is stubbed — no network). Also pins the recordLead
 * contract: succeed unless every configured durable sink fails.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// ---------- fake Upstash REST ------------------------------------------------

const FAKE_URL = "https://fake-redis.test";

function fakeRedis() {
  const kv = new Map<string, string>();
  const z = new Map<string, Map<string, number>>();
  const zset = (k: string) => {
    let m = z.get(k);
    if (!m) z.set(k, (m = new Map()));
    return m;
  };
  function run(cmd: (string | number)[]): unknown {
    const [op, ...a] = cmd.map(String);
    switch (op!.toUpperCase()) {
      case "SET": {
        const [k, v, flag] = a as [string, string, string?];
        if (flag === "NX" && kv.has(k)) return null;
        kv.set(k, v);
        return "OK";
      }
      case "GET":
        return kv.get(a[0]!) ?? null;
      case "MGET":
        return a.map((k) => kv.get(k) ?? null);
      case "EXISTS":
        return kv.has(a[0]!) ? 1 : 0;
      case "ZADD":
        zset(a[0]!).set(a[2]!, Number(a[1]));
        return 1;
      case "ZREM":
        return zset(a[0]!).delete(a[1]!) ? 1 : 0;
      case "ZCARD":
        return zset(a[0]!).size;
      case "ZRANGE": {
        const [k, start, stop, rev] = a;
        let ids = [...zset(k!).entries()].sort((x, y) => x[1] - y[1]).map(([id]) => id);
        if (rev === "REV") ids = ids.reverse();
        return ids.slice(Number(start), Number(stop) + 1);
      }
      default:
        throw new Error(`fake redis: unsupported ${op}`);
    }
  }
  return { kv, z, run };
}

let redis: ReturnType<typeof fakeRedis>;
let emails: Array<Record<string, unknown>>;
let resendFails = false;
let redisDown = false;

const realFetch = globalThis.fetch;
function installFetch() {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(FAKE_URL)) {
      if (redisDown) return new Response(JSON.stringify({ error: "down" }), { status: 503 });
      const body = JSON.parse(String(init?.body));
      if (url.endsWith("/multi-exec")) {
        return Response.json((body as (string | number)[][]).map((c) => ({ result: redis.run(c) })));
      }
      return Response.json({ result: redis.run(body) });
    }
    if (url === "https://api.resend.com/emails") {
      if (resendFails) return new Response("nope", { status: 500 });
      emails.push(JSON.parse(String(init?.body)));
      return Response.json({ id: "email_1" });
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
}

const STORE_KEYS = [
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "LEAD_STORE_DIR",
  "RESEND_API_KEY",
  "LEAD_ALERT_TO",
  "LEAD_ALERT_FROM",
];

let TMP: string;
beforeEach(async () => {
  TMP = await fs.mkdtemp(path.join(os.tmpdir(), "d14-store-"));
  for (const k of STORE_KEYS) delete process.env[k];
  redis = fakeRedis();
  emails = [];
  resendFails = false;
  redisDown = false;
  installFetch();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(async () => {
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
  await fs.rm(TMP, { recursive: true, force: true });
});

function useBackend(kind: "file" | "redis") {
  if (kind === "file") process.env.LEAD_STORE_DIR = TMP;
  else {
    process.env.KV_REST_API_URL = FAKE_URL;
    process.env.KV_REST_API_TOKEN = "test-token";
  }
}

let ipSeq = 0;
function post(url: string, body: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${++ipSeq % 250}` },
    body: JSON.stringify(body),
  });
}

async function routes() {
  vi.resetModules();
  const [intake, waitlist, preview, store] = await Promise.all([
    import("../src/app/api/intake/route"),
    import("../src/app/api/waitlist/route"),
    import("../src/app/api/preview-lead/route"),
    import("../src/lib/day14-store"),
  ]);
  return { intake: intake.POST, waitlist: waitlist.POST, preview: preview.POST, store: store.day14Store };
}

const intakeBody = {
  source: "intake-form",
  submission_id: "web-1",
  sku: "site",
  fields: { email: "Owner@Example.com", company_name: "Gulf Pools" },
};

// ---------- per-backend route tests -----------------------------------------

for (const backend of ["file", "redis"] as const) {
  describe(`lead routes on the ${backend} backend`, () => {
    beforeEach(() => useBackend(backend));

    test("intake stores an intake-submitted event; replay of the same submission is a no-op", async () => {
      const r = await routes();
      // NextRequest-compatible enough for these handlers.
      const res = await r.intake(post("/api/intake", intakeBody) as never);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ ok: true, stored: true, submission_id: "web-1" });

      const again = await r.intake(post("/api/intake", intakeBody) as never);
      expect(again.status).toBe(200);

      const rows = await r.store().listEvents({ kind: "intake-submitted" });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: "intake-submitted",
        agent: "intake-form",
        processed_at: null,
        payload: { submission_id: "web-1", email: "Owner@Example.com", company: "Gulf Pools" },
      });
      // Unprocessed → the Mac poller will see it.
      expect(await r.store().listEvents({ unprocessedOnly: true })).toHaveLength(1);
    });

    test("intake validation still 400s", async () => {
      const r = await routes();
      const res = await r.intake(post("/api/intake", { fields: { company_name: "x" } }) as never);
      expect(res.status).toBe(400);
    });

    test("waitlist dedupes on email", async () => {
      const r = await routes();
      const a = await r.waitlist(post("/api/waitlist", { email: "A@b.co", source: "t" }) as never);
      expect(await a.json()).toEqual({ ok: true, alreadyOnList: false });
      const b = await r.waitlist(post("/api/waitlist", { email: "a@b.co" }) as never);
      expect(await b.json()).toEqual({ ok: true, alreadyOnList: true });
      expect(await r.store().listEvents({ kind: "waitlist-submitted" })).toHaveLength(1);
    });

    test("preview-lead stores one event per submission", async () => {
      const r = await routes();
      const body = { name: "Sam", trade: "pools", city: "Naples", email: "Sam@x.io", token: "tok" };
      const res = await r.preview(post("/api/preview-lead", body) as never);
      expect(res.status).toBe(200);
      const rows = await r.store().listEvents({ kind: "preview-lead-submitted" });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.payload).toMatchObject({ email: "sam@x.io", city: "Naples" });
    });

    test("customers + leads: find by email, update, insert-once lead", async () => {
      const { day14Store } = await import("../src/lib/day14-store");
      const s = day14Store();
      const c = await s.insertCustomer({ slug: "gulf", company_name: "Gulf", email: "G@x.io", sku: "site", status: "awaiting-intake" });
      expect((await s.findCustomerByEmail("g@X.io"))?.id).toBe(c.id);
      await s.updateCustomer(c.id, { status: "building" });
      expect((await s.findCustomerBySlug("gulf"))?.status).toBe("building");
      await expect(s.insertCustomer({ slug: "gulf", company_name: "G2", email: "z@x.io", sku: "site", status: "x" })).rejects.toThrow(/slug/);

      const l1 = await s.upsertLead({ brand: "marque", email: "a@b.co", kind: "waitlist", external_id: "m:1" });
      const l2 = await s.upsertLead({ brand: "marque", email: "a@b.co", kind: "waitlist", external_id: "m:1" });
      expect(l1.duplicate).toBe(false);
      expect(l2).toMatchObject({ duplicate: true, lead: { id: l1.lead.id } });
      expect(await s.listLeads({ brand: "marque" })).toHaveLength(1);
    });

    test("markProcessed removes an event from the unprocessed queue", async () => {
      const { day14Store } = await import("../src/lib/day14-store");
      const s = day14Store();
      const { event } = await s.appendEvent({ kind: "console-prompt", payload: { text: "hi" } });
      await s.updateEvent(event.id, { processed_at: new Date().toISOString(), processed_by: "test" });
      expect(await s.listEvents({ unprocessedOnly: true })).toHaveLength(0);
      expect((await s.getEvent(event.id))?.processed_by).toBe("test");
    });
  });
}

// ---------- recordLead sink contract -----------------------------------------

describe("recordLead sinks", () => {
  test("nothing configured → ok, not stored, payload logged", async () => {
    const r = await routes();
    const res = await r.intake(post("/api/intake", intakeBody) as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, stored: false, reason: "not_configured" });
    const logged = (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls.flat().join(" ");
    expect(logged).toContain("[lead] NOT STORED");
    expect(logged).toContain("Gulf Pools");
  });

  test("store + email → both sinks; email carries the lead", async () => {
    useBackend("redis");
    process.env.RESEND_API_KEY = "re_test";
    process.env.LEAD_ALERT_TO = "jack@example.com";
    const r = await routes();
    const res = await r.intake(post("/api/intake", intakeBody) as never);
    expect(await res.json()).toMatchObject({ ok: true, stored: true });
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: ["jack@example.com"] });
    expect(String(emails[0]!.subject)).toContain("Gulf Pools");
  });

  test("store down but email works → ok (lead not lost)", async () => {
    useBackend("redis");
    redisDown = true;
    process.env.RESEND_API_KEY = "re_test";
    process.env.LEAD_ALERT_TO = "jack@example.com";
    const r = await routes();
    const res = await r.intake(post("/api/intake", intakeBody) as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, stored: true });
    expect(emails).toHaveLength(1);
  });

  test("every configured sink fails → 500", async () => {
    useBackend("redis");
    redisDown = true;
    process.env.RESEND_API_KEY = "re_test";
    process.env.LEAD_ALERT_TO = "jack@example.com";
    resendFails = true;
    const r = await routes();
    const res = await r.intake(post("/api/intake", intakeBody) as never);
    expect(res.status).toBe(500);
    const w = await r.waitlist(post("/api/waitlist", { email: "x@y.co" }) as never);
    expect(w.status).toBe(500);
  });

  test("duplicate waitlist signup sends no second email", async () => {
    useBackend("file");
    process.env.RESEND_API_KEY = "re_test";
    process.env.LEAD_ALERT_TO = "jack@example.com";
    const r = await routes();
    await r.waitlist(post("/api/waitlist", { email: "dup@x.co" }) as never);
    await r.waitlist(post("/api/waitlist", { email: "dup@x.co" }) as never);
    expect(emails).toHaveLength(1);
  });
});
