# Marketing preview captures

The marketing site's product previews (`public/images/marketing/real/*.webp`, `hero-storefront.webp`, `dashboard-glimpse.webp`,
`ai-diagnosis-glimpse.webp`) are screenshots of a dedicated **showcase** demo tenant (`showcase.localhost:3000`, `isDemo`, plan
business, Africa/Nairobi, display name "Savanna Agro Supply"). The real `demo` tenant is never touched. All data is fictional
(`@example.test` emails). Do not delete the tenant: it is the source for future re-captures.

Re-run (dev server must be up on http://localhost:3000; allow 60-120 s compiles):

1. `npx tsx --env-file=.env.local scripts/db/provision-demo-tenant.mts --subdomain showcase`  (creates/resets the base demo content)
2. `npx tsx --env-file=.env.local scripts/marketing/seed-showcase.mts`  (rich layer: ~67 customers over 11 signup months, ~400 orders over a year with a growth curve, reviews, 44 diagnoses, 16 chats, 10 officers with photos, distinct product images in `public/images/showcase/`, verified dose guidance, dosage crops). Idempotent.
3. `npx tsx --env-file=.env.local scripts/marketing/capture-showcase.mts <outDir> [key,key]`  (Playwright, 1600x1000 @2x, mobile 390x844; signs in as the published demo owner; writes PNG + webp per key)
4. Review the PNGs, then `npx tsx scripts/marketing/install-previews.mts <outDir> [<fallbackDir>]` to encode webp (same filenames, size budgets) into `public/images/marketing`.

Notes: the diagnose result uses a mocked `/api/diagnose` response, diagnosis-log thumbnails are rewritten in the browser (signed Cloudinary URLs do not exist for seeded rows), the dashboard banners and dev badge are hidden by an init script. If a page's UI changes (the dose calculator became a wizard) update the `prep*` functions in `capture-showcase.mts`.
