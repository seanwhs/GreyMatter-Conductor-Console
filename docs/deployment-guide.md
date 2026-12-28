# Greymatter Conductor Console — Deployment Guide

Target platform: **Vercel** (Next.js 16 App Router) + **Neon** (managed
PostgreSQL) + **Clerk** (authentication). Every step is also valid for any
Node host and any Postgres provider; only the dashboards differ.

## 0. Prerequisites

- Node 20.9+ (24 recommended), npm 11+
- A Neon project (free tier is sufficient to start)
- A Clerk application (development keys work; production keys when going live)
- A GitHub repository for CI and deploys

## 1. Create the database

1. Create a Neon project → copy the pooled connection string
   (`postgresql://…?sslmode=require`).
2. Apply migrations from a machine with the URL in `.env`:

```bash
npm install
cp .env.example .env    # paste DATABASE_URL
npm run db:migrate
npm run db:seed         # optional demo tenant; skip for a clean production start
```

Migrations are plain SQL under `db/migrations/` and are idempotent to apply in
order. Never edit an applied migration; generate a new one with
`npm run db:generate`.

## 2. Configure Clerk

1. Create a Clerk application. Enable the sign-in/sign-up components you want.
2. Copy the **publishable key** and **secret key**.
3. Create your founder user in Clerk, then seed the matching member row so the
   console recognizes you (membership is an explicit, auditable decision — see
   docs/auth.md).

New Clerk users are NOT auto-provisioned by design. Add members by inserting
rows with the Clerk user id as `external_id` (roles: owner, operator,
reviewer, auditor).

## 3. Deploy to Vercel

1. Push the repository to GitHub.
2. In Vercel → New Project → import the repo (framework auto-detected).
3. Environment variables (Production + Preview): `DATABASE_URL`,
   `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `GM_ENV=production`.
4. Deploy. First build runs `next build` — no DB access is needed at build
   time (pages are dynamic).
5. Verify: `GET /api/health` returns `{"status":"ok","driver":"postgres",…}`.

## 4. Worker scheduling (queue processing)

The queue is drained by `POST /api/queue/tick`. Schedule it with Vercel Cron in
`vercel.json`:

```json
{
  "crons": [
    { "path": "/api/queue/tick", "schedule": "*/5 * * * *" }
  ]
}
```

Every claim, success, failure, dead-letter and breaker transition is written to
the audit chain.

## 5. First-run configuration (in the console)

1. **Settings** — daily review-unit budget, warning threshold, daily spend
   ceiling, review-unit costs per activity.
2. **Sentences** — write your first standing instructions, submit, approve.
3. **Gates** — create a release gate with the six standard checks.
4. **Runbooks** — publish at least one operating procedure and rehearse it.

## 6. Local / offline mode

Set no `DATABASE_URL` and no `GM_DB_DRIVER` → the console uses an embedded
in-memory PGlite database (ephemeral). Set `GM_DB_DRIVER=pglite` explicitly for
tests. Production must always use a real Postgres URL.

## 7. Backups

- Neon: enable point-in-time restore and take logical backups (`pg_dump`) on
  your own schedule.
- The console's own evidence export (`GET /api/exports/audit?download=true`,
  `GET /api/exports/bundle.zip`) is a portable, verifiable snapshot: store it
  off-platform weekly. Verify chain validity after restore with
  `GET /api/audit/verify`.

## 8. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Build fails with Clerk errors | Missing keys during build | Set both Clerk vars in the build environment |
| `DATABASE_URL is not set` at runtime | Neither URL nor PGlite configured | Set `DATABASE_URL` or `GM_DB_DRIVER=pglite` |
| Sign-in loops to `/sign-in` | Member row missing for the Clerk user | Insert the member row (step 2) |
| Queue never drains | No scheduler hitting `/api/queue/tick` | Add the cron (step 4) |
| Audit verify reports broken chain | DB restored from partial dump or manual edits | Restore a consistent snapshot; never edit `audit_events` |

## 9. Production checklist

- [ ] `DATABASE_URL` uses a pooled Neon string and `sslmode=require`
- [ ] Clerk production keys set; dev-identity cookie path unreachable
- [ ] Owner member row created and logged in successfully
- [ ] `/api/health` returns postgres driver
- [ ] Cron scheduled for `/api/queue/tick`
- [ ] Settings configured; first sentence approved; first gate run evaluated
- [ ] Evidence export downloaded and stored off-platform
- [ ] `GET /api/audit/verify` returns `valid: true`
