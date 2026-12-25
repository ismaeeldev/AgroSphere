// Marketing showcase tenant seed. Run AFTER the demo provisioner has created the tenant:
//   npx tsx --env-file=.env.local scripts/db/provision-demo-tenant.mts --subdomain showcase
//   npx tsx --env-file=.env.local scripts/marketing/seed-showcase.mts
// Layers rich, believable, clearly-fictional data (all emails @example.test) on the `showcase` isDemo tenant so product
// screenshots look alive: ~50 customers across 11 signup months, ~120 orders, reviews, diagnoses, chats, extra officers and
// distinct product images (generated from the existing product photos into public/images/showcase/). Re-runnable: it deletes
// its own rows (ids prefixed dm_showcase_x*) first. It never touches the real `demo` tenant.
import fs from "node:fs";
import { estimateStripeFeeMinor } from "../../lib/payments/stripe-fee";
const demoFeeMinor = (total: number) => estimateStripeFeeMinor(Math.round(total * 100), "USD");
import path from "node:path";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";

const SUB = "showcase";
const rng = (() => { let a = 20261110; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
const pick = <T,>(a: T[]): T => a[Math.floor(rng() * a.length)];
const money = (n: number) => n.toFixed(2);
const DAY = 864e5;
const now = new Date();

const FIRST = ["Amina", "Brian", "Catherine", "Daniel", "Esther", "Felix", "Grace", "Hassan", "Irene", "James", "Kevin", "Lucy", "Moses", "Naomi", "Oscar", "Purity", "Quentin", "Rachel", "Simon", "Tabitha", "Victor", "Wanjiku", "Yusuf", "Zawadi", "Peter", "Mary", "John", "Faith", "Collins", "Beatrice"];
const LAST = ["Mwangi", "Otieno", "Kamau", "Njoroge", "Chebet", "Wekesa", "Odhiambo", "Kiprop", "Mutua", "Achieng", "Barasa", "Cherono", "Gitau", "Karanja", "Langat", "Maina", "Nyambura", "Omondi", "Rotich", "Waweru"];
const CITIES: [string, string][] = [["Nakuru", "Nakuru County"], ["Eldoret", "Uasin Gishu"], ["Nyeri", "Nyeri County"], ["Meru", "Meru County"], ["Kisumu", "Kisumu County"], ["Thika", "Kiambu County"], ["Naivasha", "Nakuru County"]];
const REVIEW_TEXT = ["Worked exactly as described, visible results within two weeks.", "Great value and fast delivery. Will reorder next season.", "Easy to apply and the dosage guidance was clear.", "Noticeably healthier crop compared to last season.", "Good product, packaging arrived intact.", "Reliable results on my tomatoes, highly recommend.", "The field officer recommended this and it did not disappoint."];
const DISEASES: [string, string][] = [["Late blight", "fungal"], ["Early blight", "fungal"], ["Powdery mildew", "fungal"], ["Aphid infestation", "pest"], ["Maize stem borer damage", "pest"], ["Coffee leaf rust", "fungal"], ["Nitrogen deficiency", "nutrient"], ["Whitefly infestation", "pest"], ["Healthy leaf", "healthy"]];
const CHATS: [string, string][] = [
  ["What is the best time to spray fungicide on tomatoes?", "Spray preventively every 10 days from transplanting, early morning or late afternoon, and shorten the interval in wet weather. Always follow the label rate. Source: Crop Protection Handbook."],
  ["How much NPK should I apply per acre of maize?", "A balanced base dressing at planting followed by one or two nitrogen top-dressings at tillering is typical. The Dosage Calculator can give an exact figure for your acreage."],
  ["Is neem oil safe for beneficial insects?", "Neem is a mild repellent with low impact on most beneficials when applied in the evening. Avoid spraying open flowers where bees forage."],
  ["My coffee leaves have orange powder underneath, what is it?", "That pattern is consistent with coffee leaf rust. A three-spray fungicide schedule aligned with the rains usually controls it. Try the Diagnose tool with a photo for confirmation."],
  ["Do you deliver bulk fertiliser to Eldoret?", "Yes, bulk orders ship from our regional store with volume pricing from 20 bags. Check the product page for tier prices."],
  ["What protective gear is required when mixing concentrates?", "Chemical-resistant gloves, long-sleeved coverall, rubber boots and eye protection, mixed in a well-ventilated area. Source: Safe Handling and PPE Guide."],
];
const PHOTO: Record<string, string> = { pest: "pestKill.png", fungal: "cropGuard.png", growth: "bioGrow.png", weed: "agrishield.png" };

async function genImages(products: { id: string; roleTag: string | null }[]): Promise<Map<string, string>> {
  const out = path.resolve("public/images/showcase");
  fs.mkdirSync(out, { recursive: true });
  const res = new Map<string, string>();
  let i = 0;
  for (const p of products) {
    const src = path.resolve("public/images/products", PHOTO[p.roleTag ?? "growth"] ?? "bioGrow.png");
    const size = 1000 + (i % 4) * 140;
    const left = Math.max(0, Math.min(2048 - size, 1024 - Math.round(size / 2) + ((i % 3) - 1) * 30));
    const top = Math.max(0, Math.min(2048 - size, 1024 - Math.round(size * 0.58) + ((i % 5) - 2) * 14));
    const file = `p-${String(i).padStart(2, "0")}.webp`;
    await sharp(src).extract({ left, top, width: size, height: size }).resize(720, 720).modulate({ hue: ((i * 37) % 70) - 20, saturation: 1.08 }).webp({ quality: 82 }).toFile(path.join(out, file));
    res.set(p.id, `/images/showcase/${file}`); i++;
  }
  return res;
}

const found = await prisma.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.is_platform_context','true',true)`;
  return tx.tenant.findFirst({ where: { subdomain: SUB, isDemo: true }, select: { id: true } });
}, { maxWait: 30000, timeout: 60000 });
if (!found) throw new Error("showcase tenant missing: run provision-demo-tenant.mts --subdomain showcase first");
const T = found.id;

await prisma.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.tenant_id', ${T}, true)`;
  await tx.$executeRaw`SELECT set_config('app.demo_maintenance', 'true', true)`;
  const X = `dm_${SUB}_x`;
  // ---- idempotent cleanup of this script's own rows ----
  const ordIds = (await tx.order.findMany({ where: { tenantId: T, id: { startsWith: X } }, select: { id: true } })).map((o) => o.id);
  await tx.productReview.deleteMany({ where: { tenantId: T, id: { startsWith: X } } });
  await tx.orderItem.deleteMany({ where: { orderId: { in: ordIds } } });
  await tx.diagnosisRequest.deleteMany({ where: { tenantId: T, id: { startsWith: X } } });
  await tx.order.deleteMany({ where: { tenantId: T, id: { startsWith: X } } });
  await tx.chatMessage.deleteMany({ where: { chatSessionId: { startsWith: X } } });
  await tx.chatSession.deleteMany({ where: { tenantId: T, id: { startsWith: X } } });
  await tx.user.deleteMany({ where: { tenantId: T, id: { startsWith: X } } });
  await tx.cropOption.deleteMany({ where: { tenantId: T, id: { startsWith: X } } });

  // ---- tenant presentation ----
  try { await tx.tenant.update({ where: { id: T }, data: { name: "Savanna Agro Supply", timezone: "Africa/Nairobi" } }); } catch (e) { console.warn("tenant update skipped:", (e as Error).message); }

  // ---- dosage crops: valid icons plus a fuller grid ----
  await tx.cropOption.updateMany({ where: { tenantId: T, name: "Coffee" }, data: { icon: "Leaf" } });
  await tx.cropOption.updateMany({ where: { tenantId: T, name: "Cotton" }, data: { icon: "Flower2" } });
  await tx.cropOption.createMany({ data: [["Wheat", "Wheat", "0.95"], ["Cabbage", "Leaf", "1.20"], ["Avocado", "Trees", "1.35"], ["Beans", "Sprout", "0.90"]].map(([name, icon, multiplier], i) => ({ id: `${X}crp${i}`, tenantId: T, name, icon, multiplier })) });

  // ---- dose guidance signed off (the calculator refuses unverified guidance) ----
  for (const d of await tx.productDosageConfig.findMany({ where: { tenantId: T } })) {
    const base = Number(d.baseDoseValue);
    await tx.productDosageConfig.update({ where: { id: d.id }, data: { maxDoseValue: (base * 4).toFixed(3), packSizeValue: (base * 100).toFixed(3), waterLitersPerAcre: "200.0", sprayCount: 3, sprayIntervalDays: 10, preHarvestDays: 7, reentryHours: 12, ppeNotes: "Gloves, long sleeves, eye protection and a mask when mixing.", methods: ["foliar"], guidanceSource: "Savanna Agro label guide 2026 (demo data)", guidanceVersion: "2026.1", guidanceVerifiedAt: now } });
  }

  // ---- products: distinct images, ratings, a few low-stock ----
  const prods = await tx.product.findMany({ where: { tenantId: T }, select: { id: true, sku: true, name: true, price: true, roleTag: true, stock: true }, orderBy: { sku: "asc" } });
  const imgs = await genImages(prods);
  for (const [i, p] of prods.entries()) {
    const rating = (4.1 + ((i * 7) % 9) / 10).toFixed(2);
    await tx.product.update({ where: { id: p.id }, data: { images: [imgs.get(p.id)!], rating, ...(i % 9 === 4 ? { stock: 3 + (i % 3) } : {}) } });
  }

  // ---- customers by signup month (cohorts) ----
  const cohortSizes = [3, 4, 4, 5, 5, 6, 6, 7, 8, 9, 10]; // oldest -> current month
  const custs: { id: string; name: string; createdAt: Date; city: [string, string] }[] = [];
  cohortSizes.forEach((n, ci) => {
    const monthsAgo = cohortSizes.length - 1 - ci;
    for (let k = 0; k < n; k++) {
      const created = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 2 + Math.floor(rng() * 12), 9 + Math.floor(rng() * 8));
      if (created > now) created.setTime(now.getTime() - (1 + Math.floor(rng() * 6)) * DAY);
      custs.push({ id: `${X}u${custs.length}`, name: `${pick(FIRST)} ${pick(LAST)}`, createdAt: created, city: pick(CITIES) });
    }
  });
  await tx.user.createMany({ data: custs.map((c, i) => ({ id: c.id, tenantId: T, roles: ["customer" as const], name: c.name, email: `${c.name.toLowerCase().replace(/\s/g, ".")}.${i}@example.test`, emailVerified: c.createdAt, createdAt: c.createdAt })) });

  // ---- orders: cohort-driven retention ----
  const orderRows: Record<string, unknown>[] = [], itemRows: Record<string, unknown>[] = [], reviewRows: Record<string, unknown>[] = [];
  const reviewed = new Set<string>();
  const sellable = prods.filter((p) => p.stock > 0);
  let oi = 0;
  const slots: [(typeof custs)[number], Date][] = [];
  for (const c of custs) {
    const ageDays = (now.getTime() - c.createdAt.getTime()) / DAY;
    const nOrders = 1 + Math.floor((ageDays / 30) * (0.5 + rng() * 0.5));
    for (let k = 0; k < Math.min(nOrders, 7); k++) {
      const when = new Date(c.createdAt.getTime() + (k === 0 ? 1 + rng() * 4 : k * 30 * (0.8 + rng() * 0.5)) * DAY);
      if (when <= now) slots.push([c, when]);
    }
  }
  // steady daily flow with a growth curve: repeat orders over the last 90 days (weighted towards recent), never before signup
  for (let j = 0; j < 150; j++) {
    const c = pick(custs.filter((x) => now.getTime() - x.createdAt.getTime() > 10 * DAY));
    const lo = Math.max(c.createdAt.getTime() + 2 * DAY, now.getTime() - 90 * DAY);
    slots.push([c, new Date(lo + (now.getTime() - lo) * Math.pow(rng(), 0.7))]);
  }
  // guaranteed believable daily flow for the last 14 days (so revenue charts never end at zero), 2-6 orders/day
  for (let d = 0; d < 14; d++) {
    const n = 2 + Math.floor(rng() * 5);
    for (let k = 0; k < n; k++) {
      const c = pick(custs.filter((x) => now.getTime() - x.createdAt.getTime() > 10 * DAY));
      const when = new Date(now.getTime() - d * DAY - (d === 0 ? rng() * 0.4 : rng() * 0.9) * DAY);
      if (when.getTime() > c.createdAt.getTime() + DAY) slots.push([c, when]);
    }
  }
  {
    for (const [c, when] of slots) {
      const age = (now.getTime() - when.getTime()) / DAY;
      const r = rng();
      let status: string;
      if (age > 14) status = r < 0.88 ? "delivered" : r < 0.93 ? "refunded" : r < 0.97 ? "cancelled" : "payment_failed";
      else if (age > 3) status = r < 0.6 ? "delivered" : r < 0.9 ? "shipped" : "processing";
      else status = r < 0.4 ? "payment_confirmed" : r < 0.75 ? "processing" : r < 0.9 ? "pending" : "shipped";
      const id = `${X}o${oi++}`;
      const lines = Array.from({ length: 1 + Math.floor(rng() * 3) }, () => pick(sellable));
      const uniq = [...new Map(lines.map((l) => [l.id, l])).values()];
      let subtotal = 0;
      uniq.forEach((p, j) => { const q = 2 + Math.floor(rng() * 10); subtotal += Number(p.price) * q; itemRows.push({ id: `${id}_i${j}`, orderId: id, productId: p.id, name: p.name, price: money(Number(p.price)), quantity: q }); });
      const tax = subtotal * 0.05, total = subtotal + tax;
      const paid = ["payment_confirmed", "processing", "shipped", "delivered", "refunded"].includes(status);
      const disputed = status === "delivered" && oi % 41 === 0;
      orderRows.push({
        id, tenantId: T, customerId: c.id, status, subtotal: money(subtotal), tax: money(tax), total: money(total), currency: "USD",
        applicationFeeAmount: paid ? money(demoFeeMinor(total) / 100) : "0.00",
      ...(paid ? { stripeFeeEstimateMinor: demoFeeMinor(total), stripeFeeActualMinor: demoFeeMinor(total), feeReconciledAt: when, feeVariance: "0.00" } : {}),
        shippingAddress: { fullName: c.name, phone: "+254700000199", line1: "Plot 12, Farm Road", line2: "", city: c.city[0], region: c.city[1], postalCode: "20100", country: "Kenya" },
        cancelledBy: status === "cancelled" ? "customer" : null, stockDecrementedAt: paid ? when : null, refundedAmount: status === "refunded" ? money(total) : "0.00", createdAt: when,
        ...(disputed ? { disputeReason: "product_not_received", disputeEvidenceDueBy: new Date(now.getTime() + 6 * DAY), disputeAmount: money(total) } : {}),
      });
      if (status === "delivered" && rng() < 0.4) {
        const p = uniq[0]; const key = c.id + p.id;
        if (!reviewed.has(key)) { reviewed.add(key); reviewRows.push({ id: `${X}r${reviewRows.length}`, tenantId: T, productId: p.id, customerId: c.id, orderId: id, rating: rng() < 0.75 ? 5 : 4, body: pick(REVIEW_TEXT), createdAt: new Date(when.getTime() + 4 * DAY) }); }
      }
    }
  }
  await tx.order.createMany({ data: orderRows as never });
  await tx.orderItem.createMany({ data: itemRows as never });
  await tx.productReview.createMany({ data: reviewRows as never });

  // ---- AI diagnoses over ~60 days ----
  const fungal = prods.filter((p) => p.roleTag === "fungal"), pest = prods.filter((p) => p.roleTag === "pest"), growth = prods.filter((p) => p.roleTag === "growth");
  const dg: Record<string, unknown>[] = [];
  for (let i = 0; i < 44; i++) {
    const [d, cat] = pick(DISEASES);
    const pool = cat === "fungal" ? fungal : cat === "pest" ? pest : cat === "nutrient" ? growth : [];
    const conf = cat === "healthy" ? 0.96 : 0.62 + rng() * 0.36;
    dg.push({ id: `${X}d${i}`, tenantId: T, userId: i % 5 === 0 ? pick(custs).id : null, anonymousId: i % 5 === 0 ? null : `showcase-guest-${i}`, imageUrl: "/images/seed/diagnosis/sample-leaf-blight.webp", kindwiseResponse: { seed: true }, status: "complete", detectedDisease: d, confidence: conf.toFixed(4), belowConfidenceThreshold: conf < 0.7, diseaseCategory: cat, recommendedProductIds: conf < 0.7 ? [] : pool.slice(0, 2).map((p) => p.id), disclaimerAcknowledgedAt: now, createdAt: new Date(now.getTime() - rng() * 60 * DAY) });
  }
  await tx.diagnosisRequest.createMany({ data: dg as never });

  // ---- chat logs ----
  for (let i = 0; i < 16; i++) {
    const [q, a] = CHATS[i % CHATS.length]; const sid = `${X}c${i}`; const at = now.getTime() - rng() * 30 * DAY;
    await tx.chatSession.create({ data: { id: sid, tenantId: T, anonymousId: `showcase-guest-c${i}`, sessionId: `showcase-session-${i}`, disclaimerAcknowledgedAt: now, createdAt: new Date(at) } });
    await tx.chatMessage.createMany({ data: [{ id: `${sid}_m0`, chatSessionId: sid, role: "user", content: q, sourceChunkIds: [], createdAt: new Date(at) }, { id: `${sid}_m1`, chatSessionId: sid, role: "assistant", content: a, sourceChunkIds: [], createdAt: new Date(at + 6e4) }] });
  }

  // ---- extra field officers (global Officer rows via the SECURITY DEFINER function) ----
  const extra = [
    { n: "Dr. Wanjiru Maina", r: "Plant Pathologist", s: ["Plant pathology", "Tomato and potato"], e: "12 years", lat: -0.7167, lng: 36.4333, rt: "4.9", rv: 58 },
    { n: "Joseph Barasa", r: "Irrigation and Agronomy Advisor", s: ["Irrigation", "Maize"], e: "10 years", lat: 0.2827, lng: 34.7519, rt: "4.7", rv: 36 },
    { n: "Ruth Nduta", r: "Greenhouse Horticulturist", s: ["Greenhouse crops", "Drip irrigation"], e: "8 years", lat: -1.0332, lng: 37.0693, rt: "4.8", rv: 44 },
    { n: "Dr. Kiplagat Rono", r: "Soil Scientist", s: ["Soil testing", "Liming programmes"], e: "16 years", lat: 0.0236, lng: 35.01, rt: "4.9", rv: 71 },
    { n: "Hellen Adhiambo", r: "Post-harvest Specialist", s: ["Storage", "Aflatoxin control"], e: "9 years", lat: -0.0917, lng: 34.768, rt: "4.6", rv: 29 },
  ];
  for (const [i, o] of extra.entries()) {
    const oid = `dm_${SUB}_off_${10 + i}`;
    if (!(await tx.officer.findUnique({ where: { id: oid } }))) await tx.$queryRaw`SELECT create_officer(${oid}::text, ${o.n}::text, ${null}::text, ${"+25470000011" + i}::text, ${null}::text, ${o.e}::text, ${o.s}::text[])`;
    await tx.officerTenantListing.upsert({ where: { tenantId_officerId: { tenantId: T, officerId: oid } }, update: {}, create: { id: `dm_${SUB}_lst_${10 + i}`, officerId: oid, tenantId: T, role: o.r, lat: o.lat, lng: o.lng, availability: "available", isVerified: true, rating: o.rt, reviewsCount: o.rv, consentRecordedAt: now } });
  }
  console.log(JSON.stringify({ customers: custs.length, orders: orderRows.length, reviews: reviewRows.length, diagnoses: dg.length, products: prods.length }));
}, { maxWait: 30000, timeout: 120000 });

// Officer photos: the app role cannot write the global Officer table, so use the owner connection (DIRECT_URL) when available.
// Existing project seed portraits are reused for four officers; the rest keep their initials avatar.
try {
  const { Pool, neonConfig } = await import("@neondatabase/serverless");
  if (typeof WebSocket !== "undefined") neonConfig.webSocketConstructor = WebSocket;
  const client = new Pool({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL });
  const photos: [string, string][] = [["dm_showcase_off_00", "sarah-khan"], ["dm_showcase_off_01", "ahmed-raza"], ["dm_showcase_off_03", "kamran-iqbal"], ["dm_showcase_off_13", "tariq-mahmood"]];
  for (const [id, f] of photos) await client.query('UPDATE "Officer" SET image = $1 WHERE id = $2', [`/images/seed/officers/officer-${f}.webp`, id]);
  await client.end();
} catch (e) { console.warn("officer photos skipped:", (e as Error).message); }
process.exit(0);
