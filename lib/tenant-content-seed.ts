import type { Prisma, PrismaClient } from "@prisma/client";
import {
  HOME_LOCALE,
  HOME_PAGE_KEY,
  HOME_SECTION_DEFAULTS,
  HOME_SECTION_KEYS,
} from "@/lib/storefront/home-content-defaults";

import { applySectionOverrides, readMasterSeed } from "@/lib/platform-settings/seeds";

type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends">;

// SRS 2.2.1 step 5's approval seeding is NOT limited to the Category/Product catalog — it also
// covers default CMS content for the new tenant's own storefront. `PageConfig` doesn't exist in
// the schema yet (Module 2.7 deliberately deferred the fuller theme/CMS model to Module 9; a
// tenant with no TenantTheme row renders the platform-default palette, see Module 7.1).
// SectionContent DOES exist and supports a real tenantId (the same model Module 4.2-4.4 use for
// tenantId:null platform-owned marketing content), so this seeds the tenant's Storefront Home page
// content via that model.
//
// Module 7.2 — extended from the original single `home/hero` row (headline + subheadline only) to
// a COMPLETE row set: one published row for EVERY pure-content section the Home page renders
// (hero, why-choose, crop-solutions, testimonials, chat-faq, newsletter, contact), from the same
// HOME_SECTION_DEFAULTS the page falls back to — so a freshly-approved tenant's Home page is fully
// populated from its OWN rows (none of them hit the missing-row fallback path). Categories and
// Products are live catalog data (seeded by prisma/seed/seed-catalog.ts), not SectionContent.
//
// `{{storeName}}` tokens are stored as-is and substituted with Tenant.name at render time, so a
// later tenant rename is reflected without rewriting content rows.
//
// Called inside the SAME $transaction as the catalog seed and owner-User creation in the approve
// route (with app.tenant_id already set for that transaction — SectionContent's RLS WITH CHECK
// requires it) — a failure here rolls back the whole approval, same as a catalog-seed failure.
export function defaultHomeSectionRows(tenantId: string, publishedAt: Date): Prisma.SectionContentCreateManyInput[] {
  return HOME_SECTION_KEYS.map((key) => {
    const d = HOME_SECTION_DEFAULTS[key];
    return {
      tenantId,
      pageKey: HOME_PAGE_KEY,
      sectionKey: d.sectionKey,
      locale: HOME_LOCALE,
      headline: d.headline,
      subheadline: d.subheadline || null,
      body: JSON.stringify(d.body),
      imageUrl: d.imageUrl,
      order: d.order,
      isVisible: true,
      publishedAt,
    };
  });
}

export async function seedDefaultTenantContent(tx: Tx, tenantId: string): Promise<void> {
  // Module 13.3: master Default Content Seed overrides apply to NEW tenants only (this runs once, in the approval transaction).
  const master = await readMasterSeed(tx);
  await tx.sectionContent.createMany({ data: applySectionOverrides(defaultHomeSectionRows(tenantId, new Date()), master.sections) });
}

// Module 7.2 — one-off backfill for tenants approved BEFORE the seed above was extended (they got
// only the original `home/hero` row). Inserts ONLY the sections that tenant has no published row
// for; never touches an existing row (that content is the tenant's own). Idempotent. `tx` must
// already have app.tenant_id = tenantId set (withTenantContext). Returns the inserted sectionKeys.
export async function backfillDefaultTenantContent(tx: Tx, tenantId: string): Promise<string[]> {
  const existing = await tx.sectionContent.findMany({
    where: { tenantId, pageKey: HOME_PAGE_KEY, locale: HOME_LOCALE, publishedAt: { not: null }, supersededAt: null },
    select: { sectionKey: true },
  });
  const have = new Set(existing.map((r) => r.sectionKey));
  const missing = defaultHomeSectionRows(tenantId, new Date()).filter((r) => !have.has(r.sectionKey));
  if (missing.length > 0) await tx.sectionContent.createMany({ data: missing });
  return missing.map((r) => r.sectionKey);
}
