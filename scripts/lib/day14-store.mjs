/**
 * day14-store.mjs — plain-Node client for the Day14 store, for scripts that
 * run outside Next (events-poller on the Mac mini, import script).
 *
 * Same data layout as src/lib/day14-store/index.ts — keep them in sync:
 *   redis: d14:ev:<id> (JSON), d14:ev:all / d14:ev:kind:<kind> /
 *          d14:ev:unprocessed (zsets scored by created_at ms),
 *          d14:ev:dedupe:<key> → id; customers d14:cu:*; leads d14:ld:*.
 *   file:  <LEAD_STORE_DIR>/day14-store.json { events, customers, leads }.
 *
 * Env (from process.env or a passed object):
 *   KV_REST_API_URL + KV_REST_API_TOKEN  (or UPSTASH_REDIS_REST_URL/_TOKEN)
 *   LEAD_STORE_DIR                        (file backend)
 */

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export function openStore(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  const P = env.DAY14_STORE_PREFIX || "d14";
  if (url && token) return redisStore(url.replace(/\/$/, ""), token, P);
  if (env.LEAD_STORE_DIR) return fileStore(env.LEAD_STORE_DIR);
  return null;
}

const ms = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : Date.now();
};

function redisStore(url, token, P) {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  async function call(cmd) {
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(cmd) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) throw new Error(`redis ${cmd[0]}: ${body.error ?? res.status}`);
    return body.result;
  }
  async function tx(cmds) {
    const res = await fetch(`${url}/multi-exec`, { method: "POST", headers, body: JSON.stringify(cmds) });
    const body = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(body)) throw new Error(`redis multi-exec: ${body?.error ?? res.status}`);
    const err = body.find((r) => r.error);
    if (err) throw new Error(`redis multi-exec: ${err.error}`);
    return body.map((r) => r.result);
  }
  const K = {
    event: (id) => `${P}:ev:${id}`,
    events: `${P}:ev:all`,
    kind: (k) => `${P}:ev:kind:${k}`,
    unprocessed: `${P}:ev:unprocessed`,
    dedupe: (k) => `${P}:ev:dedupe:${k}`,
    customer: (id) => `${P}:cu:${id}`,
    customers: `${P}:cu:all`,
    customerEmail: (e) => `${P}:cu:email:${e.trim().toLowerCase()}`,
    customerSlug: (s) => `${P}:cu:slug:${s}`,
    lead: (id) => `${P}:ld:${id}`,
    leads: `${P}:ld:all`,
    leadsByBrand: (b) => `${P}:ld:brand:${b}`,
    leadExternal: (b, x) => `${P}:ld:ext:${b}:${x}`,
  };
  return {
    backend: "redis",
    async listUnprocessed(limit = 20) {
      const ids = await call(["ZRANGE", K.unprocessed, 0, limit - 1]);
      if (!ids.length) return [];
      const raws = await call(["MGET", ...ids.map(K.event)]);
      return raws.filter(Boolean).map((r) => JSON.parse(r));
    },
    async getEvent(id) {
      const raw = await call(["GET", K.event(id)]);
      return raw ? JSON.parse(raw) : null;
    },
    async updateEvent(id, patch) {
      const cur = await this.getEvent(id);
      if (!cur) return null;
      const next = { ...cur, ...patch, id };
      const cmds = [["SET", K.event(id), JSON.stringify(next)]];
      if (next.processed_at) cmds.push(["ZREM", K.unprocessed, id]);
      await tx(cmds);
      return next;
    },
    /** Import path: keeps id/created_at/processed_*; idempotent on id. */
    async putEvent(ev) {
      const exists = await call(["EXISTS", K.event(ev.id)]);
      if (exists) return false;
      const s = ms(ev.created_at);
      const cmds = [
        ["SET", K.event(ev.id), JSON.stringify(ev)],
        ["ZADD", K.events, s, ev.id],
        ["ZADD", K.kind(ev.kind), s, ev.id],
      ];
      if (!ev.processed_at) cmds.push(["ZADD", K.unprocessed, s, ev.id]);
      if (ev.dedupe_key) cmds.push(["SET", K.dedupe(ev.dedupe_key), ev.id, "NX"]);
      await tx(cmds);
      return true;
    },
    async putCustomer(c) {
      const exists = await call(["EXISTS", K.customer(c.id)]);
      if (exists) return false;
      await tx([
        ["SET", K.customer(c.id), JSON.stringify(c)],
        ["ZADD", K.customers, ms(c.created_at), c.id],
        ["SET", K.customerEmail(c.email), c.id],
        ["SET", K.customerSlug(c.slug), c.id],
      ]);
      return true;
    },
    async putLead(l) {
      const exists = await call(["EXISTS", K.lead(l.id)]);
      if (exists) return false;
      const s = ms(l.created_at);
      const cmds = [
        ["SET", K.lead(l.id), JSON.stringify(l)],
        ["ZADD", K.leads, s, l.id],
        ["ZADD", K.leadsByBrand(l.brand), s, l.id],
      ];
      if (l.external_id) cmds.push(["SET", K.leadExternal(l.brand, l.external_id), l.id, "NX"]);
      await tx(cmds);
      return true;
    },
    async counts() {
      const [e, c, l] = await Promise.all([call(["ZCARD", K.events]), call(["ZCARD", K.customers]), call(["ZCARD", K.leads])]);
      return { events: e, customers: c, leads: l };
    },
  };
}

function fileStore(dir) {
  const file = path.join(dir, "day14-store.json");
  async function read() {
    try {
      const db = JSON.parse(await fs.readFile(file, "utf8"));
      return { events: db.events ?? [], customers: db.customers ?? [], leads: db.leads ?? [] };
    } catch {
      return { events: [], customers: [], leads: [] };
    }
  }
  async function write(db) {
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db, null, 2));
    await fs.rename(tmp, file);
  }
  const put = (coll) => async (row) => {
    const db = await read();
    if (db[coll].some((x) => x.id === row.id)) return false;
    db[coll].push(row);
    await write(db);
    return true;
  };
  return {
    backend: "file",
    async listUnprocessed(limit = 20) {
      const db = await read();
      return db.events
        .filter((e) => !e.processed_at)
        .sort((a, b) => ms(a.created_at) - ms(b.created_at))
        .slice(0, limit);
    },
    async getEvent(id) {
      return (await read()).events.find((e) => e.id === id) ?? null;
    },
    async updateEvent(id, patch) {
      const db = await read();
      const i = db.events.findIndex((e) => e.id === id);
      if (i < 0) return null;
      db.events[i] = { ...db.events[i], ...patch, id };
      await write(db);
      return db.events[i];
    },
    putEvent: put("events"),
    putCustomer: put("customers"),
    putLead: put("leads"),
    async counts() {
      const db = await read();
      return { events: db.events.length, customers: db.customers.length, leads: db.leads.length };
    },
  };
}
