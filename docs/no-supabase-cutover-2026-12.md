# Day14 without Supabase — cutover runbook (Dec 2026)

Branch `feat/no-supabase-lead-store-2026-12` (based on `feat/cinematic-rebuild-2026-06` @ 1dca0a0d).
Goal: retire Supabase project `day14-studio` (ref grpfffwzzwxhivjpokev) and drop the $55/mo Pro plan.

## What replaced Supabase

| Was (Supabase)                         | Now                                                      |
| -------------------------------------- | -------------------------------------------------------- |
| `events` / `customers` / `leads` tables | Day14 store — `src/lib/day14-store` (Upstash Redis REST) |
| service-role client `supabase-server.ts` | deleted; `@supabase/supabase-js` removed               |
| form routes write `events`             | `src/lib/lead-sinks.ts` → store + optional Resend alert + log |
| events-poller PostgREST polling        | `scripts/lib/day14-store.mjs` (same Redis)              |
| admin console transport                | store `console-prompt` events                            |
| /dashboard/system "Supabase" check     | "Day14 store" check                                      |
| IG/TikTok video host (Supabase Storage, never used) | stub `uploadToHost` → manual-upload mode      |

Local dev / tests: `LEAD_STORE_DIR=./.data/day14-store` uses a JSON file instead of Redis.

## Env vars

New (injected by the Vercel ↔ Upstash integration when the DB is connected to day14-studio):
`KV_REST_API_URL`, `KV_REST_API_TOKEN` (it may also add `KV_REST_API_READ_ONLY_TOKEN`, `KV_URL`, `REDIS_URL`; unused).

Optional lead alerts: `LEAD_ALERT_TO` (+ existing `RESEND_API_KEY`), `LEAD_ALERT_FROM`
(must be a Resend-verified sender; default `onboarding@resend.dev` only delivers to the Resend account owner).

Remove after cutover: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

Mac mini `~/Documents/studio/.env.local`: add `KV_REST_API_URL` + `KV_REST_API_TOKEN`, then restart the events-poller LaunchAgent.

## Order

1. Create Upstash Redis (free plan) via Vercel Marketplace, connect to day14-studio (Production + Preview).
2. Preview deploy of this branch; submit /intake, waitlist, preview-lead; check `/dashboard/system`.
3. Import: `node scripts/import-supabase-export.mjs --dir <export> --env-file .env.local` (idempotent, keeps ids and processed_at).
4. Publish to production; submit one real test lead; confirm it lands (store + email if enabled).
5. Update the mini's `.env.local`, restart events-poller, confirm heartbeat.
6. Remove the Supabase env vars, then pause/delete the Supabase project and downgrade the plan.
