# Scripts

Operational/QA scripts grouped by area. `run-fast-tests.mts` stays at the top level (it is what `npm test` runs). `load/` holds the k6 script.

Scripts read `.env.local`: run as `npx tsx --env-file=.env.local scripts/<area>/<file>.mts` (the header of each script has its exact usage). Anything named `*live*`, `audit-*`, `dash-*`, `qa-*` talks to a running dev/production server (BASE_URL or `<tenant>.localhost:3300`) and a database; run them only against throwaway tenants.

## Areas

| Folder | Files | What |
|---|---|---|
| `_scratch/` | 52 | Ad-hoc one-off live scripts kept for reference (_d_live*, _d2/, _d3/, _live-*). Not maintained; safe to delete when no longer useful. |
| `ai-rag/` | 5 | BYOK live checks, RAG eval (`npm run eval:rag`), metadata backfill. Need DB / keys. |
| `audit/` | 75 | Audit A-D live scripts (seed, peek, matrix, idor, csv, browser): DB + running server, throwaway tenants. |
| `checks/` | 21 | Static/CI gates behind `npm run check:*` (routes, a11y, perf, secrets, env parity, migrations, CLS). Mostly no DB; check:migrations/parity and *-cls need DB or server. |
| `dashboard/` | 33 | Dashboard live audit/shot scripts (dash-*, run-dashboard-*). Need server + DB. |
| `db/` | 7 | Migrations apply, staging/demo seed, owner creation/reset, DB round-trip measurement. Need DATABASE_URL. |
| `dev/` | 5 | Developer helpers: demo MFA/TOTP, demo session, browser lock, nav matrix. |
| `marketing/` | 11 | Marketing screenshot/vitals/crossbrowser scripts (see marketing/README.md). Need BASE_URL server. |
| `misc/` | 1 | Unclassified one-off. |
| `module17/` | 2 | Module 17 golden baseline + validation. `module17-baseline.mts` writes tests/golden/module17. |
| `ops/` | 7 | Backup dry-run/drill/RTO, smoke test, restart-prod.ps1, tenant page profiling. |
| `payments/` | 6 | Payment inventory, live e2e/storefront matrix, Stripe webhook listing, fake Connect. Need Stripe test keys + server. |
| `storefront/` | 38 | Storefront live verification, CLS/perf probes, SFA tenant mutation scripts. Need server (+DB). |
| `superadmin/` | 8 | Super-admin live a11y/flows/inp/matrix scripts. Need server + DB. |

Also: `load/` (k6), `run-fast-tests.mts`, `restart-prod.ps1` (now `ops/`).

## npm entry points

`check:*`, `smoke`, `backup:*`, `eval:rag`, `dev:demo-mfa`, `stripe:events` all point into these folders; see package.json.
