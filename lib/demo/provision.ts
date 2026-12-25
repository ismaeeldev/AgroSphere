// Module 15.4 (SRS 5.22) - idempotent provisioning + reset of the permanent demo tenant.
//
// ONE function does both jobs: `provisionDemoTenant` creates the tenant if missing, then (re)seeds its content to the canonical
// state. The daily Inngest reset calls the very same function, so "reset" can never drift from "seed". It is safe to re-run:
// all tenant content is wiped and re-created under deterministic ids (dm_<subdomain>_*), so counts are identical every run.
//
// Reuses the SAME versioned seed infrastructure every approved tenant gets (seedDefaultCatalog + seedDefaultTenantContent) and
// layers the demo-only content from ./content on top. A throwaway tenant (tests) may use another subdomain, but a REAL tenant
// (isDemo = false) is never touched: the function refuses.
import { createHash } from "node:crypto";
import { estimateStripeFeeMinor } from "@/lib/payments/stripe-fee";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { seedDefaultCatalog } from "../../prisma/seed/seed-catalog";
import { seedDefaultTenantContent } from "@/lib/tenant-content-seed";
import { SETTINGS_PAGE_KEYS } from "@/lib/cms/shared";
import {
  DEMO_CUSTOMER_EMAIL, DEMO_OWNER_EMAIL, DEMO_PASSWORD, demoOwnerPassword, DEMO_STAFF, DEMO_SUBDOMAIN, DEMO_TENANT_NAME, demoId,
} from "./constants";
import {
  DEMO_BUNDLES, DEMO_CASE_STUDIES, DEMO_CHAT, DEMO_CROPS, DEMO_CUSTOMERS, DEMO_DIAGNOSES, DEMO_DISCOUNTS, DEMO_DOCS,
  DEMO_DOSE_SAMPLES, DEMO_DOSE_SOURCE, DEMO_DOSE_VERSION,
  DEMO_ABOUT, DEMO_EXTRA_PRODUCTS, DEMO_OFFICERS, DEMO_ORDERS, DEMO_REVIEWS, DEMO_TENANT_FIELDS,
} from "./content";
import { DEMO_EXTRA_CUSTOMERS, planDemoExtraReviewOrders } from "./content-reviews";
import { recomputeProductRating } from "@/lib/reviews/storefront";

type Tx = Prisma.TransactionClient;

export type Embed = (texts: string[]) => Promise<number[][]>;

export interface DemoProvisionOptions {
  subdomain?: string;
  name?: string;
  /** Override for the real embedder (the CLI `--real-embeddings` flag). Default: deterministic fake vectors, no vendor call. */
  embed?: Embed;
  trigger?: "cli" | "cron" | "event" | "test";
  now?: Date;
}

export interface DemoProvisionResult { tenantId: string; created: boolean; counts: Record<string, number> }

/** Deterministic unit-norm 1536-d pseudo embedding (no network). Stable per text, so reruns are byte-identical. */
export function fakeEmbedding(text: string, dims = 1536): number[] {
  let s = createHash("sha256").update(text).digest().readUInt32LE(0) || 1;
  const v = new Array<number>(dims);
  let norm = 0;
  for (let i = 0; i < dims; i++) {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    v[i] = (s / 0xffffffff) * 2 - 1;
    norm += v[i] * v[i];
  }
  norm = Math.sqrt(norm);
  return v.map((x) => Number((x / norm).toFixed(6)));
}
export const fakeEmbed: Embed = async (texts) => texts.map((t) => fakeEmbedding(t));

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
/** Demo orders carry the Stripe fee exactly as the live pass-through would (2.9% + 30c, kept on refunded orders). */
const demoFeeMinor = (total: number) => estimateStripeFeeMinor(Math.round(total * 100), "USD");

async function ensureTenant(subdomain: string, name: string): Promise<{ id: string; created: boolean }> {
  return withPlatformContext(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.demo_maintenance', 'true', true)`;
    const existing = await tx.tenant.findUnique({ where: { subdomain }, select: { id: true, isDemo: true } });
    if (existing && !existing.isDemo) throw new Error(`Refusing to provision: tenant "${subdomain}" exists and is NOT a demo tenant.`);
    const canonical = {
      name, businessCategory: "Agricultural inputs", status: "active" as const, plan: "business" as const, isDemo: true,
      ownerName: "Demo Owner", ownerEmail: DEMO_OWNER_EMAIL, defaultLocale: "en", defaultCurrency: "USD",
      suspensionReason: null, suspensionReasonDetail: null, suspendedAt: null, deletedAt: null, deletionRecoveryExpiresAt: null,
      hardDeletedAt: null, subdomainRetired: false, regulatoryReviewStatus: "not_required" as const, customPriceOverride: null,
      customPriceOverrideReason: null, severityMultiplierLow: "1.0", severityMultiplierModerate: "1.5", severityMultiplierSevere: "2.0",
      setupChecklistDismissedAt: new Date(), staffSeatsUsed: 1 + DEMO_STAFF.length, lowStockEmailDigestEnabled: false,
      chatSystemPromptPrefix: null, diagnosisEnabled: true, ...DEMO_TENANT_FIELDS,
    };
    if (existing) {
      await tx.tenant.update({ where: { id: existing.id }, data: canonical });
      return { id: existing.id, created: false };
    }
    const t = await tx.tenant.create({ data: { ...canonical, subdomain }, select: { id: true } });
    return { id: t.id, created: true };
  });
}

/** Two concurrent first runs both see "missing"; the loser hits the subdomain unique index (P2002) and simply re-runs as an update. */
async function ensureTenantRaceSafe(subdomain: string, name: string): Promise<{ id: string; created: boolean }> {
  try {
    return await ensureTenant(subdomain, name);
  } catch (e) {
    if ((e as { code?: string }).code !== "P2002") throw e;
    return ensureTenant(subdomain, name);
  }
}

/** Read-only plan (CLI --dry-run): what a real run WOULD do. Writes nothing; refuses (reports) a non-demo subdomain. */
export async function planDemoProvision(subdomain: string = DEMO_SUBDOMAIN): Promise<{ subdomain: string; action: "create" | "reset" | "refuse"; reason?: string }> {
  const t = await withPlatformContext((tx) => tx.tenant.findUnique({ where: { subdomain }, select: { isDemo: true } }));
  if (!t) return { subdomain, action: "create" };
  if (!t.isDemo) return { subdomain, action: "refuse", reason: "exists and is NOT a demo tenant" };
  return { subdomain, action: "reset" };
}

/** Wipes every piece of tenant-owned content (never the Tenant row, AiSpendDaily, AuditLog or Stripe linkage). */
async function wipeContent(tx: Tx, tenantId: string): Promise<void> {
  const t = { tenantId };
  await tx.productReview.deleteMany({ where: t });
  await tx.discountRedemption.deleteMany({ where: { order: t } });
  await tx.orderNote.deleteMany({ where: { order: t } });
  await tx.orderItem.deleteMany({ where: { order: t } });
  await tx.demoDiagnosisUse.deleteMany({ where: t }); // the one-free-scan record resets with the customers
  await tx.demoChatUse.deleteMany({ where: t }); // every demo visitor starts with 10 fresh chat messages after the reset
  await tx.diagnosisRequest.deleteMany({ where: t });
  await tx.order.deleteMany({ where: t });
  await tx.wishlist.deleteMany({ where: t });
  await tx.stockWatch.deleteMany({ where: t });
  await tx.bundleCartItem.deleteMany({ where: { bundle: t } });
  await tx.cartItem.deleteMany({ where: { cart: t } });
  await tx.cart.deleteMany({ where: t });
  await tx.lowStockEvent.deleteMany({ where: t });
  await tx.productImportRow.deleteMany({ where: t });
  await tx.productImportJob.deleteMany({ where: t });
  await tx.moderationItem.deleteMany({ where: t });
  await tx.caseStudy.deleteMany({ where: t });
  await tx.productDosageConfig.deleteMany({ where: t });
  await tx.cropOption.deleteMany({ where: t });
  await tx.diseaseProductMappingRule.deleteMany({ where: t });
  await tx.bundleItem.deleteMany({ where: t });
  await tx.bundle.deleteMany({ where: t });
  await tx.discount.deleteMany({ where: t });
  await tx.product.deleteMany({ where: t });
  await tx.category.deleteMany({ where: t });
  await tx.documentChunk.deleteMany({ where: t });
  await tx.tenantDocument.deleteMany({ where: t });
  await tx.chatMessage.deleteMany({ where: { chatSession: t } });
  await tx.chatSession.deleteMany({ where: t });
  await tx.sectionContent.deleteMany({ where: t });
  await tx.pageConfig.deleteMany({ where: t });
  await tx.officerTenantListing.deleteMany({ where: t });
  await tx.tenantTheme.deleteMany({ where: t });
  await tx.dashboardTheme.deleteMany({ where: t });
  await tx.staffInvite.deleteMany({ where: t });
  await tx.emailVerificationToken.deleteMany({ where: t });
  // Not seeded, so everything here was created by someone using the demo (QA runs, visitors): removed on every reset.
  // SupportTicket/TicketReply: app_user has no DELETE grant on TicketReply (permission denied), so tickets are only detached from users, never deleted.
  await tx.supportTicket.updateMany({ where: t, data: { submittedByUserId: null, assignedTo: null } });
  await tx.customerMessage.deleteMany({ where: t });
  await tx.newsletterSubscriber.deleteMany({ where: t });
  await tx.notificationRead.deleteMany({ where: t });
  await tx.uploadedAsset.deleteMany({ where: t });
  const users = { user: t };
  await tx.session.deleteMany({ where: users });
  await tx.account.deleteMany({ where: users });
  await tx.passwordResetToken.deleteMany({ where: users });
  await tx.user.deleteMany({ where: t });
}

async function seedContent(tx: Tx, tenantId: string, sub: string, embed: Embed, now: Date): Promise<void> {
  // Serialise concurrent runs (CLI + cron + manual event) for the same demo tenant: without this the loser fails on the
  // deterministic-id unique indexes after the winner commits. With it the second run waits, then wipes and reseeds cleanly.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`demo-provision:${sub}`}))`;
  await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
  await tx.$executeRaw`SELECT set_config('app.demo_maintenance', 'true', true)`;
  await wipeContent(tx, tenantId);

  // ---- users (published static credentials; one shared bcrypt hash per run) ----
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const ownerPasswordHash = await bcrypt.hash(demoOwnerPassword(), 10); // F-811: not the published password on a real production deployment
  const uid = (k: string) => demoId(sub, "usr_", k);
  await tx.user.createMany({
    data: [
      { id: uid("owner"), tenantId, roles: ["tenant_owner"], name: "Demo Owner", email: DEMO_OWNER_EMAIL, passwordHash: ownerPasswordHash, emailVerified: now },
      ...DEMO_STAFF.map((s) => ({ id: uid(s.key), tenantId, roles: [...s.roles], name: s.name, email: s.email, passwordHash, emailVerified: now })),
      ...[...DEMO_CUSTOMERS, ...DEMO_EXTRA_CUSTOMERS].map((c) => ({ id: uid(c.key), tenantId, roles: ["customer" as const], name: c.name, email: c.email, passwordHash, emailVerified: now })),
    ],
  });

  // ---- catalog: the shared versioned seed, then the demo extension ----
  // Deterministic ids for the base catalog too, so a reset never breaks links/bookmarks to demo categories and products.
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  await seedDefaultCatalog(tenantId, undefined, tx, { category: (n) => demoId(sub, "cat_", slug(n)), product: (sku, n) => demoId(sub, "bprd_", slug(sku || n)) });
  await seedDefaultTenantContent(tx, tenantId);
  const cats = await tx.category.findMany({ where: { tenantId }, select: { id: true, name: true } });
  const catId = new Map(cats.map((c) => [c.name, c.id]));
  const pid = (sku: string) => demoId(sub, "prd_", sku);
  await tx.product.createMany({
    data: DEMO_EXTRA_PRODUCTS.map((p) => ({
      id: pid(p.sku), tenantId, categoryId: catId.get(p.categoryName) as string, name: p.name, description: p.description, price: p.price,
      sku: p.sku, roleTag: p.roleTag, stock: p.stock, rating: p.rating, images: [p.image], priceBreaks: p.priceBreaks ?? undefined,
    })),
  });
  const base = await tx.product.findMany({ where: { tenantId, sku: { not: { startsWith: "DEMO-" } } }, select: { id: true, sku: true } });
  // Base-catalog products get volume tiers too (Standard+ feature) so every category demonstrates it.
  for (const b of base.slice(0, 4)) {
    const p = await tx.product.findUnique({ where: { id: b.id }, select: { price: true } });
    const price = Number(p?.price ?? 0);
    await tx.product.update({ where: { id: b.id }, data: { priceBreaks: [{ minQty: 10, price: money(price * 0.92) }, { minQty: 25, price: money(price * 0.85) }] } });
  }
  const idOfSku = new Map<string, string>([...base.map((b) => [b.sku as string, b.id] as [string, string]), ...DEMO_EXTRA_PRODUCTS.map((p) => [p.sku, pid(p.sku)] as [string, string])]);
  const priceOfSku = new Map<string, number>();
  const nameOfSku = new Map<string, string>();
  for (const p of await tx.product.findMany({ where: { tenantId }, select: { sku: true, price: true, name: true } })) { priceOfSku.set(p.sku as string, Number(p.price)); nameOfSku.set(p.sku as string, p.name); }

  await tx.cropOption.createMany({ data: DEMO_CROPS.map((c, i) => ({ id: demoId(sub, "crp_", i), tenantId, name: c.name, icon: c.icon, multiplier: c.multiplier })) });
  // SAMPLE guidance, verified as of now and labelled as demo data in its source text (see DEMO_DOSE_SAMPLES).
  await tx.productDosageConfig.createMany({
    data: DEMO_EXTRA_PRODUCTS.filter((p) => p.dose && DEMO_DOSE_SAMPLES[p.sku]).map((p) => {
      const d = DEMO_DOSE_SAMPLES[p.sku];
      return {
        id: demoId(sub, "dos_", p.sku), tenantId, productId: pid(p.sku), baseDoseValue: d.value, baseDoseUnit: d.unit, description: "Sample demo guidance per acre. Always read the real product label.",
        packSizeValue: d.pack, waterLitersPerAcre: d.water, sprayCount: d.sprays, sprayIntervalDays: d.interval, preHarvestDays: d.phi, ppeNotes: d.ppe,
        maxDoseValue: d.max, maxApplicationsPerSeason: d.maxApps, reentryHours: d.reentry, mixingNotes: d.mixing, storageNotes: d.storage, restrictedUse: !!d.restricted, methods: d.methods,
        guidanceSource: DEMO_DOSE_SOURCE, guidanceVersion: DEMO_DOSE_VERSION, guidanceVerifiedAt: now,
        stageMultipliers: (d.stages ?? []).map((e) => ({ name: e.name, multiplier: Number(e.multiplier) })), targetMultipliers: (d.targets ?? []).map((e) => ({ name: e.name, kind: e.kind, multiplier: Number(e.multiplier) })), seedDosePer100kg: d.seedPer100kg ?? null,
        incompatibleProductIds: (d.incompatibleSkus ?? []).map((sku) => pid(sku)),
      };
    }),
  });

  // ---- bundles + discounts ----
  for (const [i, b] of DEMO_BUNDLES.entries()) {
    const bid = demoId(sub, "bnd_", i);
    await tx.bundle.create({ data: { id: bid, tenantId, name: b.name, description: b.description, bundlePrice: b.price, items: b.items.map(([sku, quantity]) => ({ productId: idOfSku.get(sku), quantity })) } });
    await tx.bundleItem.createMany({ data: b.items.map(([sku, quantity]) => ({ tenantId, bundleId: bid, productId: idOfSku.get(sku) as string, quantity })) });
  }
  await tx.discount.createMany({
    data: DEMO_DISCOUNTS.map((d, i) => ({ id: demoId(sub, "dsc_", i), tenantId, code: d.code, type: d.type, value: d.value, minimumOrderValue: d.minimumOrderValue, usageLimitPerCustomer: null, expiryDate: new Date(now.getTime() + 365 * 864e5) })),
  });

  // ---- case studies ----
  await tx.caseStudy.createMany({
    data: DEMO_CASE_STUDIES.map((c, i) => ({
      id: demoId(sub, "cs_", i), tenantId, crop: c.crop, location: c.location, farmerName: c.farmer, problem: c.problem, solution: c.solution,
      result: c.result, yieldIncrease: c.yieldIncrease, successRate: c.successRate, duration: c.duration, tags: c.tags,
      productId: idOfSku.get(c.sku) ?? null, beforeImageUrl: `/images/cases/before${(i % 4) + 1}.png`, afterImageUrl: `/images/cases/after${(i % 4) + 1}.png`, isPublished: true, publishedAt: new Date(now.getTime() - (i + 1) * 7 * 864e5),
      timeline: [{ day: 1, title: "Baseline", description: "Scouting and soil sample taken." }, { day: 14, title: "First application", description: "Programme started per label." }, { day: 60, title: "Review", description: "Crop assessed against the control block." }],
    })),
  });

  // ---- page toggles: EVERY optional page enabled, with SEO copy ----
  await tx.pageConfig.createMany({
    data: SETTINGS_PAGE_KEYS.map((k) => ({ id: demoId(sub, "pg_", k), tenantId, pageKey: k, isEnabled: true, metaTitle: `${DEMO_TENANT_NAME} - ${k}`, metaDescription: "Explore the AgroSphere demo storefront: a fully working crop protection and nutrition store." })),
  });

  // ---- About page (SF3): a demo store shows the whole feature; real tenants opt in by publishing their own story ----
  await tx.sectionContent.createMany({
    data: DEMO_ABOUT.map((r, i) => ({ id: demoId(sub, "ab_", r.sectionKey), tenantId, pageKey: "about", sectionKey: r.sectionKey, locale: "en", headline: r.headline, subheadline: r.subheadline, body: r.body, imageUrl: r.imageUrl ?? null, order: i, isVisible: true, publishedAt: new Date() })),
  });

  // ---- field officers (global Officer rows + this tenant's listings) ----
  const officerIds = DEMO_OFFICERS.map((_, i) => demoId(sub, "offpk_", i));
  // Officer is a GLOBAL, read-only-for-app_user table (Module 9.1): the only sanctioned write is the SECURITY DEFINER
  // create_officer(), which is INSERT-only. Demo officers are therefore created once (deterministic ids) and kept across
  // resets - they are reference identities, not tenant-owned data; only this tenant's LISTINGS (above) are wiped/recreated.
  const haveOfficers = new Set((await tx.officer.findMany({ where: { id: { in: officerIds } }, select: { id: true } })).map((o) => o.id));
  for (const [i, o] of DEMO_OFFICERS.entries()) {
    if (haveOfficers.has(officerIds[i])) continue;
    await tx.$queryRaw`SELECT create_officer(${officerIds[i]}::text, ${o.name}::text, ${o.image}::text, ${o.phone}::text, ${null}::text, ${o.exp}::text, ${o.spec}::text[])`;
  }
  await tx.officerTenantListing.createMany({
    data: DEMO_OFFICERS.map((o, i) => ({ id: demoId(sub, "lst_", i), officerId: officerIds[i], tenantId, role: o.role, lat: o.lat, lng: o.lng, availability: "available" as const, isVerified: true, rating: o.rating, reviewsCount: o.reviews, consentRecordedAt: now })),
  });

  // ---- orders across lifecycle states, order items, reviews ----
  const orderRows: Prisma.OrderCreateManyInput[] = [];
  const itemRows: Prisma.OrderItemCreateManyInput[] = [];
  const reviewRows: Prisma.ProductReviewCreateManyInput[] = [];
  // Extra delivered orders that carry the additional product reviews (up to 3 products each), appended so earlier order ids stay stable.
  const extraOrders = planDemoExtraReviewOrders();
  const allOrders: typeof DEMO_ORDERS = [...DEMO_ORDERS, ...extraOrders.map((e) => ["" + e.cust, "delivered" as const, e.daysAgo, e.items.map((it) => [it.sku, 1] as [string, number])] as (typeof DEMO_ORDERS)[number])];
  for (const [i, [cust, status, daysAgo, lines]] of allOrders.entries()) {
    const oid = demoId(sub, "ord_", i);
    const subtotal = lines.reduce((acc, [sku, q]) => acc + (priceOfSku.get(sku) ?? 0) * q, 0);
    const tax = subtotal * 0.05;
    const total = subtotal + tax;
    const paid = ["payment_confirmed", "processing", "shipped", "delivered", "refunded"].includes(status);
    const createdAt = new Date(now.getTime() - daysAgo * 864e5 - i * 36e5);
    orderRows.push({
      id: oid, tenantId, customerId: uid(cust), status, subtotal: money(subtotal), tax: money(tax), total: money(total), currency: "USD",
      applicationFeeAmount: paid ? money(demoFeeMinor(total) / 100) : "0.00",
      ...(paid ? { stripeFeeEstimateMinor: demoFeeMinor(total), stripeFeeActualMinor: demoFeeMinor(total), feeReconciledAt: createdAt, feeVariance: "0.00" } : {}),
      shippingAddress: { fullName: [...DEMO_CUSTOMERS, ...DEMO_EXTRA_CUSTOMERS].find((c) => c.key === cust)!.name, phone: "+254700000199", line1: "Plot 12, Demo Farm Road", line2: "", city: "Nakuru", region: "Nakuru County", postalCode: "20100", country: "Kenya" },
      cancelledBy: status === "cancelled" ? "customer" : null, stockDecrementedAt: paid ? createdAt : null,
      refundedAmount: status === "refunded" ? money(total) : "0.00", createdAt,
    });
    lines.forEach(([sku, q], j) => itemRows.push({ id: `${oid}_i${j}`, orderId: oid, productId: idOfSku.get(sku) as string, name: nameOfSku.get(sku) ?? sku, price: money(priceOfSku.get(sku) ?? 0), quantity: q }));
    const extra = i >= DEMO_ORDERS.length ? extraOrders[i - DEMO_ORDERS.length] : undefined;
    extra?.items.forEach((it) => reviewRows.push({ id: demoId(sub, "rev_", `${i}_${it.sku}`), tenantId, productId: idOfSku.get(it.sku) as string, customerId: uid(cust), orderId: oid, rating: it.rating, body: it.body, tenantResponse: it.response, createdAt: new Date(createdAt.getTime() + it.reviewedAfterDays * 864e5) }));
    const review = !extra && status === "delivered" ? DEMO_REVIEWS[lines[0][0]] : undefined;
    if (review) reviewRows.push({ id: demoId(sub, "rev_", i), tenantId, productId: idOfSku.get(lines[0][0]) as string, customerId: uid(cust), orderId: oid, rating: review[0], body: review[1], createdAt: new Date(createdAt.getTime() + 3 * 864e5) });
  }
  await tx.order.createMany({ data: orderRows });
  await tx.orderItem.createMany({ data: itemRows });
  await tx.productReview.createMany({ data: reviewRows });
  // Shown ratings = the average of the reviews just seeded (the real flow does the same after every review).
  for (const productId of new Set(reviewRows.map((x) => x.productId))) await recomputeProductRating(tx, tenantId, productId);
  await tx.wishlist.createMany({ data: ["DEMO-FUN-101", "DEMO-ORG-103", "DEMO-FRT-101", "DEMO-INS-101"].map((sku, i) => ({ id: demoId(sub, "wsh_", i), tenantId, customerId: uid("farmer"), productId: idOfSku.get(sku) as string })) });

  // ---- AI knowledge base (fake or injected embeddings) ----
  const allChunkIds: string[] = [];
  const chunkTexts: string[] = [];
  for (const [d, doc] of DEMO_DOCS.entries()) {
    const did = demoId(sub, "doc_", d);
    await tx.tenantDocument.create({ data: { id: did, tenantId, fileName: doc.fileName, fileUrl: `https://example.invalid/demo-seed/${doc.fileName}`, status: "ready", uploadedBy: uid("owner"), fileSizeBytes: 120_000 + d * 17_000, pagesTotal: doc.chunks.length * 2, pagesDone: doc.chunks.length * 2 } });
    await tx.documentChunk.createMany({ data: doc.chunks.map((content, c) => ({ id: demoId(sub, `chk_${d}_`, c), documentId: did, tenantId, content, chunkIndex: c, pageStart: c * 2 + 1, pageEnd: c * 2 + 2, tokenCount: Math.ceil(content.length / 4) })) });
    doc.chunks.forEach((content, c) => { allChunkIds.push(demoId(sub, `chk_${d}_`, c)); chunkTexts.push(content); });
  }
  const vectors = await embed(chunkTexts);
  await tx.$executeRaw`UPDATE "DocumentChunk" c SET embedding = v.e::vector FROM unnest(${allChunkIds}::text[], ${vectors.map((v) => `[${v.join(",")}]`)}::text[]) AS v(id, e) WHERE c.id = v.id AND c."tenantId" = ${tenantId}`;

  // ---- sample chat + diagnosis rows (NOT synthetic-check rows: they are genuine canonical examples) ----
  for (const [i, s] of DEMO_CHAT.entries()) {
    const sid = demoId(sub, "chs_", i);
    await tx.chatSession.create({ data: { id: sid, tenantId, anonymousId: s.anon, sessionId: `demo-seed-session-${i}`, disclaimerAcknowledgedAt: now } });
    await tx.chatMessage.createMany({ data: s.turns.map(([role, content], j) => ({ id: `${sid}_m${j}`, chatSessionId: sid, role: role as "user" | "assistant", content, sourceChunkIds: role === "assistant" ? [allChunkIds[i * 3]] : [], createdAt: new Date(now.getTime() - (10 - i) * 36e5 + j * 6e4) })) });
  }
  await tx.diagnosisRequest.createMany({
    data: DEMO_DIAGNOSES.map((d, i) => ({
      id: demoId(sub, "dgn_", i), tenantId, userId: i === 0 ? uid("farmer") : null, anonymousId: i === 0 ? null : `demo-seed-guest-${i}`,
      imageUrl: `https://example.invalid/demo-seed/leaf-${i + 1}.jpg`, kindwiseResponse: { seed: true, note: "Canonical demo sample, not a vendor response." },
      status: "complete" as const, detectedDisease: d.disease, confidence: d.confidence, diseaseCategory: d.category,
      recommendedProductIds: d.skus.map((s) => idOfSku.get(s) as string), disclaimerAcknowledgedAt: now, createdAt: new Date(now.getTime() - (i + 1) * 5 * 36e5),
    })),
  });
  // Storage accounting restarts from what the seed really holds (uploads made on the demo are gone with the wipe above).
  await tx.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = COALESCE((SELECT SUM("fileSizeBytes") FROM "TenantDocument" WHERE "tenantId" = ${tenantId}), 0) WHERE "id" = ${tenantId}`;
}

/** Counts through the tenant-scoped RLS context (the bare client would see zero rows). */
async function countsInContext(tenantId: string): Promise<Record<string, number>> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    const where = { tenantId };
    const r: Record<string, number> = {
      categories: await tx.category.count({ where }), products: await tx.product.count({ where }), bundles: await tx.bundle.count({ where }),
      discounts: await tx.discount.count({ where }), caseStudies: await tx.caseStudy.count({ where }), reviews: await tx.productReview.count({ where }),
      orders: await tx.order.count({ where }), orderItems: await tx.orderItem.count({ where: { order: where } }), users: await tx.user.count({ where }),
      documents: await tx.tenantDocument.count({ where }), chunks: await tx.documentChunk.count({ where }),
      chatMessages: await tx.chatMessage.count({ where: { chatSession: where } }), diagnoses: await tx.diagnosisRequest.count({ where }),
      officerListings: await tx.officerTenantListing.count({ where }), pageConfigs: await tx.pageConfig.count({ where }), wishlist: await tx.wishlist.count({ where }),
      cropOptions: await tx.cropOption.count({ where }), dosageConfigs: await tx.productDosageConfig.count({ where }), sections: await tx.sectionContent.count({ where }),
    };
    return r;
  }, { maxWait: 15_000, timeout: 30_000 });
}

export async function provisionDemoTenant(opts: DemoProvisionOptions = {}): Promise<DemoProvisionResult> {
  const sub = opts.subdomain ?? DEMO_SUBDOMAIN;
  const now = opts.now ?? new Date();
  const { id: tenantId, created } = await ensureTenantRaceSafe(sub, opts.name ?? DEMO_TENANT_NAME);
  await prisma.$transaction((tx) => seedContent(tx, tenantId, sub, opts.embed ?? fakeEmbed, now), { maxWait: 30_000, timeout: 240_000 });
  const counts = await countsInContext(tenantId);
  await withPlatformContext((tx) =>
    tx.auditLog.create({ data: { actorUserId: null, actorNameSnapshot: "system:demo-reset", tenantId: null, action: AUDIT_ACTIONS.DEMO_RESET, targetType: "Tenant", targetId: tenantId, metadata: { trigger: opts.trigger ?? "cli", created, counts } } }),
  );
  return { tenantId, created, counts };
}

export { DEMO_CUSTOMER_EMAIL };

/**
 * Test cleanup ONLY: removes a throwaway demo tenant (never the real `demo` subdomain). Needs the maintenance flag because
 * the tenant_demo_protect trigger otherwise forbids deleting any isDemo tenant.
 */
export async function deleteThrowawayDemoTenant(subdomain: string): Promise<boolean> {
  if (subdomain === DEMO_SUBDOMAIN) throw new Error("Refusing to delete the real demo tenant.");
  const t = await withPlatformContext((tx) => tx.tenant.findUnique({ where: { subdomain }, select: { id: true, isDemo: true } }));
  if (!t) return false;
  if (!t.isDemo) throw new Error("Refusing: not a demo tenant.");
  // Support/impersonation history (a platform table) blocks tenant.delete via ImpersonationSession_tenantId_fkey; it is throwaway here.
  await withPlatformContext((tx) => tx.impersonationSession.deleteMany({ where: { tenantId: t.id } }));
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${t.id}, true)`;
    await tx.$executeRaw`SELECT set_config('app.demo_maintenance', 'true', true)`;
    await wipeContent(tx, t.id);
    await tx.tenantInvoiceCounter.deleteMany({ where: { tenantId: t.id } });
    await tx.tenant.delete({ where: { id: t.id } });
  }, { maxWait: 15_000, timeout: 120_000 });
  // After commit (best effort, never throws): erase the tenant folder in Cloudinary so tests stop leaving orphans.
  try {
    const { purgeTenantCloudinaryAssets } = await import("@/lib/cloudinary/purge-tenant-assets");
    await purgeTenantCloudinaryAssets(t.id);
  } catch {
    /* best effort */
  }
  return true;
}
