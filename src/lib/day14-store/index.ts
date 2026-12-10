/**
 * Day14 data store — replaces the Supabase `events` / `customers` / `leads`
 * tables (Supabase project day14-studio, retired Dec 2026).
 *
 * Backends, picked from env at call time:
 *   - "redis": Upstash Redis REST (Vercel Marketplace, free plan). Used when
 *     KV_REST_API_URL + KV_REST_API_TOKEN (names the Vercel ↔ Upstash
 *     integration injects) or UPSTASH_REDIS_REST_URL + _TOKEN are set.
 *   - "file":  JSON files under LEAD_STORE_DIR. Local dev, tests, and the
 *     Mac mini. Never on Vercel (read-only filesystem).
 *   - "none":  nothing configured. Reads return empty; writes throw
 *     StoreNotConfiguredError so callers can fall back (see lead-sinks.ts).
 *
 * Plain fetch, no SDK. Server-only: never import into a Client Component.
 */

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

// ---------- row shapes (mirror the old Supabase columns) ---------------------

export interface StoredEvent {
  id: string;
  customer_id: string | null;
  agent: string | null;
  kind: string;
  payload: Record<string, unknown>;
  created_at: string;
  processed_at: string | null;
  processed_by: string | null;
  /** Idempotency key, e.g. "stripe-checkout.session.completed:evt_123". */
  dedupe_key?: string | null;
}

export interface Customer {
  id: string;
  slug: string;
  company_name: string;
  email: string;
  phone?: string | null;
  sku: string;
  vertical?: string | null;
  status: string;
  deposit_paid_at?: string | null;
  intake_done_at?: string | null;
  preview_url?: string | null;
  production_url?: string | null;
  github_repo?: string | null;
  vercel_project?: string | null;
  intake_json?: unknown;
  brand_json?: unknown;
  notes?: string | null;
  kickoff_call_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Lead {
  id: string;
  brand: string;
  email: string;
  kind: string;
  tier: string | null;
  source: string | null;
  external_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface NewEvent {
  kind: string;
  payload?: Record<string, unknown>;
  agent?: string | null;
  customer_id?: string | null;
  dedupe_key?: string | null;
  /** Keep an original timestamp (imports, Marque backfill). */
  created_at?: string;
  id?: string;
  processed_at?: string | null;
  processed_by?: string | null;
}

export type NewCustomer = Omit<Customer, "id" | "created_at" | "updated_at"> &
  Partial<Pick<Customer, "id" | "created_at" | "updated_at">>;

export type NewLead = Omit<Lead, "id" | "created_at" | "updated_at" | "tier" | "source" | "external_id" | "payload"> &
  Partial<Pick<Lead, "id" | "created_at" | "updated_at" | "tier" | "source" | "external_id" | "payload">>;

export type BackendName = "redis" | "file" | "none";

export class StoreNotConfiguredError extends Error {
  constructor() {
    super(
      "Day14 store not configured (set KV_REST_API_URL + KV_REST_API_TOKEN, or LEAD_STORE_DIR for local)",
    );
    this.name = "StoreNotConfiguredError";
  }
}

export interface Day14Store {
  readonly backend: BackendName;
  /** Append an event. With dedupe_key, a repeat returns {duplicate:true} and writes nothing. */
  appendEvent(e: NewEvent): Promise<{ event: StoredEvent; duplicate: boolean }>;
  findEventByDedupeKey(key: string): Promise<StoredEvent | null>;
  getEvent(id: string): Promise<StoredEvent | null>;
  /** Newest first unless order === "asc". */
  listEvents(opts?: { kind?: string; limit?: number; unprocessedOnly?: boolean; order?: "asc" | "desc" }): Promise<StoredEvent[]>;
  updateEvent(id: string, patch: Partial<Omit<StoredEvent, "id">>): Promise<StoredEvent | null>;

  /** Most recently created customer with this email (case-insensitive). */
  findCustomerByEmail(email: string): Promise<Customer | null>;
  findCustomerBySlug(slug: string): Promise<Customer | null>;
  insertCustomer(c: NewCustomer): Promise<Customer>;
  updateCustomer(id: string, patch: Partial<Omit<Customer, "id">>): Promise<Customer | null>;
  listCustomers(limit?: number): Promise<Customer[]>;

  /** Insert unless (brand, external_id) already exists — Supabase upsert ignoreDuplicates. */
  upsertLead(l: NewLead): Promise<{ lead: Lead; duplicate: boolean }>;
  listLeads(opts?: { brand?: string; limit?: number }): Promise<Lead[]>;

  /** Cheap reachability check for dashboards. */
  ping(): Promise<{ ok: boolean; detail: string }>;
}

// ---------- shared helpers ---------------------------------------------------

const now = () => new Date().toISOString();
const ms = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : Date.now();
};
const norm = (email: string) => email.trim().toLowerCase();

function buildEvent(e: NewEvent): StoredEvent {
  return {
    id: e.id ?? crypto.randomUUID(),
    customer_id: e.customer_id ?? null,
    agent: e.agent ?? null,
    kind: e.kind,
    payload: e.payload ?? {},
    created_at: e.created_at ?? now(),
    processed_at: e.processed_at ?? null,
    processed_by: e.processed_by ?? null,
    dedupe_key: e.dedupe_key ?? null,
  };
}

function buildCustomer(c: NewCustomer): Customer {
  const t = now();
  return { ...c, id: c.id ?? crypto.randomUUID(), email: norm(c.email), created_at: c.created_at ?? t, updated_at: c.updated_at ?? t };
}

function buildLead(l: NewLead): Lead {
  const t = now();
  return {
    id: l.id ?? crypto.randomUUID(),
    brand: l.brand,
    email: l.email,
    kind: l.kind,
    tier: l.tier ?? null,
    source: l.source ?? null,
    external_id: l.external_id ?? null,
    payload: l.payload ?? {},
    created_at: l.created_at ?? t,
    updated_at: l.updated_at ?? t,
  };
}

// ---------- Upstash Redis REST backend ---------------------------------------

type RedisCmd = (string | number)[];

type Env = Record<string, string | undefined>;

function redisEnv(env: Env = process.env): { url: string; token: string } | null {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

const P = process.env.DAY14_STORE_PREFIX || "d14";
const K = {
  event: (id: string) => `${P}:ev:${id}`,
  events: `${P}:ev:all`,
  eventsByKind: (kind: string) => `${P}:ev:kind:${kind}`,
  unprocessed: `${P}:ev:unprocessed`,
  dedupe: (key: string) => `${P}:ev:dedupe:${key}`,
  customer: (id: string) => `${P}:cu:${id}`,
  customers: `${P}:cu:all`,
  customerEmail: (email: string) => `${P}:cu:email:${norm(email)}`,
  customerSlug: (slug: string) => `${P}:cu:slug:${slug}`,
  lead: (id: string) => `${P}:ld:${id}`,
  leads: `${P}:ld:all`,
  leadsByBrand: (brand: string) => `${P}:ld:brand:${brand}`,
  leadExternal: (brand: string, ext: string) => `${P}:ld:ext:${brand}:${ext}`,
};

class RedisStore implements Day14Store {
  readonly backend = "redis" as const;
  constructor(private cfg: { url: string; token: string }) {}

  private async call<T = unknown>(cmd: RedisCmd): Promise<T> {
    const res = await fetch(this.cfg.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmd),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
    if (!res.ok || body.error) throw new Error(`redis ${cmd[0]}: ${body.error ?? res.status}`);
    return body.result as T;
  }

  /** MULTI/EXEC — all-or-nothing. */
  private async tx(cmds: RedisCmd[]): Promise<unknown[]> {
    const res = await fetch(`${this.cfg.url}/multi-exec`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmds),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as Array<{ result?: unknown; error?: string }> | { error?: string } | null;
    if (!res.ok || !Array.isArray(body)) {
      throw new Error(`redis multi-exec: ${(body as { error?: string } | null)?.error ?? res.status}`);
    }
    const err = body.find((r) => r.error);
    if (err) throw new Error(`redis multi-exec: ${err.error}`);
    return body.map((r) => r.result);
  }

  private async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.call<string | null>(["GET", key]);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  private async mgetJson<T>(keys: string[]): Promise<T[]> {
    if (keys.length === 0) return [];
    const raws = await this.call<(string | null)[]>(["MGET", ...keys]);
    return raws.filter((r): r is string => Boolean(r)).map((r) => JSON.parse(r) as T);
  }

  async appendEvent(e: NewEvent) {
    const event = buildEvent(e);
    if (event.dedupe_key) {
      // Claim the key first; SET NX is atomic, so two racing retries can't both write.
      const claimed = await this.call<string | null>(["SET", K.dedupe(event.dedupe_key), event.id, "NX"]);
      if (claimed !== "OK") {
        const existing = await this.findEventByDedupeKey(event.dedupe_key);
        if (existing) return { event: existing, duplicate: true };
        // Key exists but the event write never landed: take it over.
        await this.call(["SET", K.dedupe(event.dedupe_key), event.id]);
      }
    }
    const score = ms(event.created_at);
    const cmds: RedisCmd[] = [
      ["SET", K.event(event.id), JSON.stringify(event)],
      ["ZADD", K.events, score, event.id],
      ["ZADD", K.eventsByKind(event.kind), score, event.id],
    ];
    if (!event.processed_at) cmds.push(["ZADD", K.unprocessed, score, event.id]);
    await this.tx(cmds);
    return { event, duplicate: false };
  }

  async findEventByDedupeKey(key: string) {
    const id = await this.call<string | null>(["GET", K.dedupe(key)]);
    return id ? this.getEvent(id) : null;
  }

  getEvent(id: string) {
    return this.getJson<StoredEvent>(K.event(id));
  }

  async listEvents(opts: { kind?: string; limit?: number; unprocessedOnly?: boolean; order?: "asc" | "desc" } = {}) {
    const limit = Math.max(1, Math.min(opts.limit ?? 50, 1000));
    const set = opts.unprocessedOnly ? K.unprocessed : opts.kind ? K.eventsByKind(opts.kind) : K.events;
    const cmd: RedisCmd = ["ZRANGE", set, 0, limit - 1];
    if (opts.order !== "asc") cmd.push("REV");
    const ids = await this.call<string[]>(cmd);
    let rows = await this.mgetJson<StoredEvent>(ids.map(K.event));
    if (opts.unprocessedOnly && opts.kind) rows = rows.filter((r) => r.kind === opts.kind);
    return rows;
  }

  async updateEvent(id: string, patch: Partial<Omit<StoredEvent, "id">>) {
    const cur = await this.getEvent(id);
    if (!cur) return null;
    const next: StoredEvent = { ...cur, ...patch, id };
    const cmds: RedisCmd[] = [["SET", K.event(id), JSON.stringify(next)]];
    if (next.processed_at) cmds.push(["ZREM", K.unprocessed, id]);
    await this.tx(cmds);
    return next;
  }

  async findCustomerByEmail(email: string) {
    const id = await this.call<string | null>(["GET", K.customerEmail(email)]);
    return id ? this.getJson<Customer>(K.customer(id)) : null;
  }

  async findCustomerBySlug(slug: string) {
    const id = await this.call<string | null>(["GET", K.customerSlug(slug)]);
    return id ? this.getJson<Customer>(K.customer(id)) : null;
  }

  async insertCustomer(c: NewCustomer) {
    const row = buildCustomer(c);
    const claimed = await this.call<string | null>(["SET", K.customerSlug(row.slug), row.id, "NX"]);
    if (claimed !== "OK") throw new Error(`customer slug already exists: ${row.slug}`);
    await this.tx([
      ["SET", K.customer(row.id), JSON.stringify(row)],
      ["ZADD", K.customers, ms(row.created_at), row.id],
      ["SET", K.customerEmail(row.email), row.id],
    ]);
    return row;
  }

  async updateCustomer(id: string, patch: Partial<Omit<Customer, "id">>) {
    const cur = await this.getJson<Customer>(K.customer(id));
    if (!cur) return null;
    const next: Customer = { ...cur, ...patch, id, updated_at: now() };
    if (patch.email) next.email = norm(patch.email);
    const cmds: RedisCmd[] = [["SET", K.customer(id), JSON.stringify(next)]];
    if (patch.email && norm(patch.email) !== cur.email) cmds.push(["SET", K.customerEmail(patch.email), id]);
    await this.tx(cmds);
    return next;
  }

  async listCustomers(limit = 100) {
    const ids = await this.call<string[]>(["ZRANGE", K.customers, 0, limit - 1, "REV"]);
    return this.mgetJson<Customer>(ids.map(K.customer));
  }

  async upsertLead(l: NewLead) {
    const lead = buildLead(l);
    if (lead.external_id) {
      const claimed = await this.call<string | null>(["SET", K.leadExternal(lead.brand, lead.external_id), lead.id, "NX"]);
      if (claimed !== "OK") {
        const id = await this.call<string | null>(["GET", K.leadExternal(lead.brand, lead.external_id)]);
        const existing = id ? await this.getJson<Lead>(K.lead(id)) : null;
        if (existing) return { lead: existing, duplicate: true };
        await this.call(["SET", K.leadExternal(lead.brand, lead.external_id), lead.id]);
      }
    }
    const score = ms(lead.created_at);
    await this.tx([
      ["SET", K.lead(lead.id), JSON.stringify(lead)],
      ["ZADD", K.leads, score, lead.id],
      ["ZADD", K.leadsByBrand(lead.brand), score, lead.id],
    ]);
    return { lead, duplicate: false };
  }

  async listLeads(opts: { brand?: string; limit?: number } = {}) {
    const limit = Math.max(1, Math.min(opts.limit ?? 100, 1000));
    const ids = await this.call<string[]>(["ZRANGE", opts.brand ? K.leadsByBrand(opts.brand) : K.leads, 0, limit - 1, "REV"]);
    return this.mgetJson<Lead>(ids.map(K.lead));
  }

  async ping() {
    try {
      const n = await this.call<number>(["ZCARD", K.events]);
      return { ok: true, detail: `redis reachable · ${n} events` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : String(err) };
    }
  }
}

// ---------- JSON-file backend (local dev / tests / Mac mini) -----------------

interface FileDb {
  events: StoredEvent[];
  customers: Customer[];
  leads: Lead[];
}

class FileStore implements Day14Store {
  readonly backend = "file" as const;
  private file: string;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(dir: string) {
    this.file = path.join(dir, "day14-store.json");
  }

  private async read(): Promise<FileDb> {
    try {
      const db = JSON.parse(await fs.readFile(this.file, "utf8")) as Partial<FileDb>;
      return { events: db.events ?? [], customers: db.customers ?? [], leads: db.leads ?? [] };
    } catch {
      return { events: [], customers: [], leads: [] };
    }
  }

  /** Serialize read-modify-write within this process; write via rename. */
  private mutate<T>(fn: (db: FileDb) => T): Promise<T> {
    const run = this.chain.then(async () => {
      const db = await this.read();
      const out = fn(db);
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(db, null, 2));
      await fs.rename(tmp, this.file);
      return out;
    });
    this.chain = run.catch(() => undefined);
    return run;
  }

  appendEvent(e: NewEvent) {
    return this.mutate((db) => {
      if (e.dedupe_key) {
        const existing = db.events.find((x) => x.dedupe_key === e.dedupe_key);
        if (existing) return { event: existing, duplicate: true };
      }
      const event = buildEvent(e);
      db.events.push(event);
      return { event, duplicate: false };
    });
  }

  async findEventByDedupeKey(key: string) {
    return (await this.read()).events.find((x) => x.dedupe_key === key) ?? null;
  }

  async getEvent(id: string) {
    return (await this.read()).events.find((x) => x.id === id) ?? null;
  }

  async listEvents(opts: { kind?: string; limit?: number; unprocessedOnly?: boolean; order?: "asc" | "desc" } = {}) {
    let rows = (await this.read()).events;
    if (opts.kind) rows = rows.filter((r) => r.kind === opts.kind);
    if (opts.unprocessedOnly) rows = rows.filter((r) => !r.processed_at);
    rows = [...rows].sort((a, b) => ms(a.created_at) - ms(b.created_at));
    if (opts.order !== "asc") rows.reverse();
    return rows.slice(0, opts.limit ?? 50);
  }

  updateEvent(id: string, patch: Partial<Omit<StoredEvent, "id">>) {
    return this.mutate((db) => {
      const i = db.events.findIndex((x) => x.id === id);
      const cur = db.events[i];
      if (!cur) return null;
      const next: StoredEvent = { ...cur, ...patch, id };
      db.events[i] = next;
      return next;
    });
  }

  async findCustomerByEmail(email: string) {
    const e = norm(email);
    const rows = (await this.read()).customers.filter((c) => c.email === e);
    return rows.sort((a, b) => ms(b.created_at) - ms(a.created_at))[0] ?? null;
  }

  async findCustomerBySlug(slug: string) {
    return (await this.read()).customers.find((c) => c.slug === slug) ?? null;
  }

  insertCustomer(c: NewCustomer) {
    return this.mutate((db) => {
      if (db.customers.some((x) => x.slug === c.slug)) throw new Error(`customer slug already exists: ${c.slug}`);
      const row = buildCustomer(c);
      db.customers.push(row);
      return row;
    });
  }

  updateCustomer(id: string, patch: Partial<Omit<Customer, "id">>) {
    return this.mutate((db) => {
      const i = db.customers.findIndex((x) => x.id === id);
      const cur = db.customers[i];
      if (!cur) return null;
      const next: Customer = { ...cur, ...patch, id, updated_at: now() };
      if (patch.email) next.email = norm(patch.email);
      db.customers[i] = next;
      return next;
    });
  }

  async listCustomers(limit = 100) {
    return [...(await this.read()).customers].sort((a, b) => ms(b.created_at) - ms(a.created_at)).slice(0, limit);
  }

  upsertLead(l: NewLead) {
    return this.mutate((db) => {
      if (l.external_id) {
        const existing = db.leads.find((x) => x.brand === l.brand && x.external_id === l.external_id);
        if (existing) return { lead: existing, duplicate: true };
      }
      const lead = buildLead(l);
      db.leads.push(lead);
      return { lead, duplicate: false };
    });
  }

  async listLeads(opts: { brand?: string; limit?: number } = {}) {
    let rows = (await this.read()).leads;
    if (opts.brand) rows = rows.filter((r) => r.brand === opts.brand);
    return [...rows].sort((a, b) => ms(b.created_at) - ms(a.created_at)).slice(0, opts.limit ?? 100);
  }

  async ping() {
    const db = await this.read();
    return { ok: true, detail: `file store · ${db.events.length} events · ${this.file}` };
  }
}

// ---------- "none" backend ---------------------------------------------------

class NoStore implements Day14Store {
  readonly backend = "none" as const;
  private fail(): never {
    throw new StoreNotConfiguredError();
  }
  async appendEvent(): Promise<{ event: StoredEvent; duplicate: boolean }> { return this.fail(); }
  async findEventByDedupeKey() { return null; }
  async getEvent() { return null; }
  async listEvents() { return []; }
  async updateEvent(): Promise<StoredEvent | null> { return this.fail(); }
  async findCustomerByEmail() { return null; }
  async findCustomerBySlug() { return null; }
  async insertCustomer(): Promise<Customer> { return this.fail(); }
  async updateCustomer(): Promise<Customer | null> { return this.fail(); }
  async listCustomers() { return []; }
  async upsertLead(): Promise<{ lead: Lead; duplicate: boolean }> { return this.fail(); }
  async listLeads() { return []; }
  async ping() { return { ok: false, detail: "not configured" }; }
}

// ---------- selection --------------------------------------------------------

export function storeBackend(env: Env = process.env): BackendName {
  if (redisEnv(env)) return "redis";
  if (env.LEAD_STORE_DIR) return "file";
  return "none";
}

const fileStores = new Map<string, FileStore>();

/** Resolved per call (cheap) so tests and env changes take effect without a restart. */
export function day14Store(env: Env = process.env): Day14Store {
  const r = redisEnv(env);
  if (r) return new RedisStore(r);
  const dir = env.LEAD_STORE_DIR;
  if (dir) {
    // One instance per dir so its write queue serializes every caller.
    let fsStore = fileStores.get(dir);
    if (!fsStore) {
      fsStore = new FileStore(dir);
      fileStores.set(dir, fsStore);
    }
    return fsStore;
  }
  return new NoStore();
}

export function storeConfigured(): boolean {
  return storeBackend() !== "none";
}
