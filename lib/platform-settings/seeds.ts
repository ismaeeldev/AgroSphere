import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { HOME_SECTION_DEFAULTS, HOME_SECTION_KEYS } from "@/lib/storefront/home-content-defaults";
import { DEFAULT_CATEGORIES, DEFAULT_PRODUCTS } from "@/prisma/seed/default-catalog";
import type { PlatformActor } from "./staff";

// Module 13.3 - Default Content Seeds (SRS 2.5.3). ONE versioned master row (DefaultContentSeed, seedVersion bumps on every save) holds
// OVERRIDES over the built-in defaults. They are applied ONLY inside the onboarding transaction of a NEW tenant (tenant-content-seed.ts /
// seed-catalog.ts) as independent copies: editing the master never touches an existing tenant's SectionContent/Category/Product rows
// (nothing here queries them), and the apply helpers below are pure functions of (defaults, overrides), so they are idempotent.

const plain = (max: number) =>
  z.string().trim().min(1).max(max)
    .refine((s) => !/[<>]/.test(s), "Plain text only: angle brackets are not allowed.")
    .refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s), "Control characters are not allowed.");

const sectionOverride = z.object({ headline: plain(200).optional(), subheadline: plain(600).optional() }).strict();
const categoryOverride = z.object({ name: plain(60).optional(), description: plain(300).optional() }).strict();
const productOverride = z
  .object({
    name: plain(120).optional(),
    description: plain(600).optional(),
    price: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, "Price must be a decimal with up to 2 places.").refine((v) => Number(v) > 0, "Price must be greater than zero.").optional(),
    stock: z.number().int().min(0).max(100000).optional(),
  })
  .strict();

export type SectionOverrides = Record<string, z.infer<typeof sectionOverride>>;
export interface CatalogOverrides { categories?: Record<string, z.infer<typeof categoryOverride>>; products?: Record<string, z.infer<typeof productOverride>> }

export const seedInputSchema = z.object({
  sections: z.record(z.string(), sectionOverride).default({}),
  catalog: z.object({ categories: z.record(z.string(), categoryOverride).default({}), products: z.record(z.string(), productOverride).default({}) }).default({ categories: {}, products: {} }),
}).superRefine((v, ctx) => {
  for (const k of Object.keys(v.sections)) if (!(HOME_SECTION_KEYS as string[]).includes(k)) ctx.addIssue({ code: "custom", message: `Unknown section "${k}".`, path: ["sections", k] });
  const catNames = new Set(DEFAULT_CATEGORIES.map((c) => c.name));
  for (const k of Object.keys(v.catalog.categories)) if (!catNames.has(k)) ctx.addIssue({ code: "custom", message: `Unknown starter category "${k}".`, path: ["catalog", "categories", k] });
  const skus = new Set(DEFAULT_PRODUCTS.map((p) => p.sku));
  for (const k of Object.keys(v.catalog.products)) if (!skus.has(k)) ctx.addIssue({ code: "custom", message: `Unknown starter product "${k}".`, path: ["catalog", "products", k] });
  const finalNames = DEFAULT_CATEGORIES.map((c) => v.catalog.categories[c.name]?.name ?? c.name);
  if (new Set(finalNames.map((n) => n.toLowerCase())).size !== finalNames.length) ctx.addIssue({ code: "custom", message: "Starter category names must stay unique.", path: ["catalog", "categories"] });
});

function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

export interface MasterSeed { seedVersion: number; sections: SectionOverrides; catalog: CatalogOverrides; updatedAt: string | null }
type Tx = Pick<Prisma.TransactionClient, "defaultContentSeed">;

/** Tolerant read used at onboarding: a malformed or missing row yields NO overrides (the built-in defaults), never a failed approval. */
export async function readMasterSeed(tx: Tx): Promise<MasterSeed> {
  const row = await tx.defaultContentSeed.findUnique({ where: { id: "singleton" } });
  if (!row) return { seedVersion: 0, sections: {}, catalog: {}, updatedAt: null };
  const parsed = seedInputSchema.safeParse({ sections: row.sections ?? {}, catalog: row.catalog ?? {} });
  return { seedVersion: row.seedVersion, sections: parsed.success ? parsed.data.sections : {}, catalog: parsed.success ? parsed.data.catalog : {}, updatedAt: row.updatedAt.toISOString() };
}

export function applySectionOverrides<T extends { sectionKey: string; headline?: string | null; subheadline?: string | null }>(rows: T[], overrides: SectionOverrides): T[] {
  return rows.map((r) => {
    const o = overrides[r.sectionKey];
    return o ? { ...r, ...(o.headline !== undefined && { headline: o.headline }), ...(o.subheadline !== undefined && { subheadline: o.subheadline }) } : r;
  });
}

export function applyCatalogOverrides(overrides: CatalogOverrides) {
  const cats = DEFAULT_CATEGORIES.map((c) => ({ ...c, ...(overrides.categories?.[c.name] ?? {}), originalName: c.name }));
  const renamed = new Map(cats.map((c) => [c.originalName, c.name]));
  const products = DEFAULT_PRODUCTS.map((p) => {
    const o = overrides.products?.[p.sku] ?? {};
    return { ...p, ...o, categoryName: renamed.get(p.categoryName) ?? p.categoryName };
  });
  return { categories: cats.map(({ originalName: _o, ...c }) => { void _o; return c; }), products };
}

export async function getMasterSeedForAdmin(): Promise<MasterSeed & { defaults: { sections: Record<string, { headline: string; subheadline: string }>; categories: { name: string; description: string }[]; products: { sku: string; name: string; description: string; price: string; stock: number; categoryName: string }[] } }> {
  const seed = await withPlatformContext((tx) => readMasterSeed(tx));
  return {
    ...seed,
    defaults: {
      sections: Object.fromEntries(HOME_SECTION_KEYS.map((k) => [k, { headline: HOME_SECTION_DEFAULTS[k].headline, subheadline: HOME_SECTION_DEFAULTS[k].subheadline }])),
      categories: DEFAULT_CATEGORIES.map((c) => ({ name: c.name, description: c.description })),
      products: DEFAULT_PRODUCTS.map((p) => ({ sku: p.sku, name: p.name, description: p.description, price: p.price, stock: p.stock, categoryName: p.categoryName })),
    },
  };
}

export async function saveMasterSeed(input: unknown, actor: PlatformActor): Promise<{ kind: "ok"; seedVersion: number } | { kind: "invalid"; message: string }> {
  const parsed = seedInputSchema.safeParse(input);
  if (!parsed.success) return { kind: "invalid", message: parsed.error.issues[0]?.message ?? "Invalid seed." };
  return withPlatformContext(async (tx) => {
    // No-op save (stored content already equals the submitted content): no version bump, no audit row.
    const existing = await tx.defaultContentSeed.findUnique({ where: { id: "singleton" } });
    if (existing) {
      const stored = seedInputSchema.safeParse({ sections: existing.sections ?? {}, catalog: existing.catalog ?? {} });
      if (stored.success && canonicalJson(stored.data) === canonicalJson(parsed.data)) return { kind: "ok" as const, seedVersion: existing.seedVersion };
    }
    // ATOMIC version bump: one upsert statement increments in the database, so concurrent saves can never read the same version and
    // both write N+1 (the old read-then-write let two publishes share a seedVersion). First-ever save lands on 2 (row default 1 + 1).
    const saved = await tx.defaultContentSeed.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", seedVersion: 2, sections: parsed.data.sections, catalog: parsed.data.catalog },
      update: { seedVersion: { increment: 1 }, sections: parsed.data.sections, catalog: parsed.data.catalog },
    });
    const next = saved.seedVersion;
    const cur = { seedVersion: next - 1 };
    // Keep the existing SeedVersion tag table (stamped on newly seeded Category/Product rows) in step with the master version.
    const top = await tx.seedVersion.findFirst({ orderBy: { version: "desc" } });
    if (!top || top.version < next) await tx.seedVersion.upsert({ where: { version: next }, create: { version: next }, update: {} });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.DEFAULT_SEED_EDITED, targetType: "DefaultContentSeed", targetId: "singleton",
        metadata: { fromVersion: cur.seedVersion, toVersion: next, sections: Object.keys(parsed.data.sections), categories: Object.keys(parsed.data.catalog.categories), products: Object.keys(parsed.data.catalog.products) },
      },
    });
    return { kind: "ok" as const, seedVersion: next };
  });
}
