# Tests

Tests are grouped by module/area. Only file *location* changed in the reorganisation; file names are unchanged.

## How to run

- Fast suite (no DB, no secrets, used by CI): `npm test` -> `scripts/run-fast-tests.mts`. It selects every `tests/**/fr-*.test.mts` whose name does not end in `-db.test.mts`, plus the named node:test suites listed in the runner (tests/byok/*, tests/audit/audit-r-*, tests/cms/cms-page-coverage + cms-edit-mode-safety). Selection is by file NAME, so it does not matter which area folder a test lives in.
- A single test: `npx tsx tests/<area>/<file>.test.mts` (plain scripts) or `npx tsx --test --test-force-exit tests/<area>/<file>.test.mts` (node:test).
- Payments hardening: `npm run test:payments`.

## Which tests need what

- `*-db.test.mts`: need a live Postgres (`.env.local` DATABASE_URL). Not run by `npm test`.
- `*-live*.mts` / `*.live.mts`: need a running server (BASE_URL / local production build, e.g. :3300) and usually a DB + throwaway tenants.
- Everything else is static/pure and runs without services.

## Shared (not moved)

- `helpers/` shared fixtures/helpers (audit-a, module17-golden, payment-invariants, r12i, superadmin-a).
- `fixtures/`, `golden/` (module17 + module17-registry snapshots; `module17-editor/module17-golden.test.mts` reads them), `byok/`, `rag-eval/` (+ results), `payments-hardening/`, `manual/` (manual real-vendor checks, never run in CI).

## Areas

| Folder | Files | -db (need DB) | live (need server) | Covers |
|---|---|---|---|---|
| `ai-rag/` | 102 | 22 | 2 | AI chat, diagnosis, dose calculator, RAG/knowledge base, BYOK (see also byok/ and rag-eval/). Includes fr-f27xx/f30xx/f33xx regressions. |
| `audit/` | 86 | 36 | 4 | Audit A-E/R regression suites (money, auth/erasure, concurrency, storefront a11y, backups). |
| `auth-security/` | 26 | 11 | 0 | Login/signup/password reset, MFA recovery, session lifetimes, tokens, data export/erasure, security review. |
| `checkout-payments/` | 92 | 50 | 0 | Stripe, checkout, refunds, payouts, disputes, billing/subscriptions, tax, credit notes, webhooks (fr-pay*, fr-f36xx/f39xx/f4xx...). |
| `closing/` | 8 | 4 | 0 | Module "closing" audit items (email templates, PDF limits, Sentry redaction, subscription decision, PII audit). |
| `cms/` | 8 | 2 | 1 | CMS page content, edit mode safety, page wiring and coverage. |
| `dashboard/` | 55 | 15 | 0 | Tenant dashboard: charts, commerce numbers, forms/lists, shell, invoices, notifications, theme. |
| `infra-ops/` | 24 | 8 | 0 | Health route, Inngest mode, staging seed guard, Sentry, CI pipeline, dependency scanning, job health, retention. |
| `marketing/` | 12 | 0 | 0 | Marketing site: links, SEO shell, pricing accuracy, motion, contact form, get-started flow. |
| `misc/` | 1 | 0 | 0 | Unclassified one-off. |
| `module-retests/` | 3 | 1 | 0 | Module 9/10 retests. |
| `module17-editor/` | 47 | 13 | 4 | Module 17 live visual editor: blocks, canvas, commands, media, publish, sections, security, golden snapshot. |
| `storefront/` | 133 | 54 | 2 | Storefront: catalog, cart, bundles, checkout UI, PDP, dose pages, newsletter, PWA, hydration/CLS/contrast (sf*, storefront-*, fr-f1xxx/f2xxx). |
| `superadmin/` | 64 | 37 | 0 | Super-admin/platform: guards, impersonation, billing jobs, lifecycle, health signals, tenant management (fr-f6xx too). |
| `tenant-rbac/` | 23 | 10 | 0 | Tenant isolation, RLS coverage, cross-module consistency, signup isolation, applications/trial lifecycle (fr-f1xx). |
