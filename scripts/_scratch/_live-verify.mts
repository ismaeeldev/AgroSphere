/* eslint-disable @typescript-eslint/no-explicit-any -- dev QA script */
// DEV-ONLY live verification round against the :3300 production build, on THROWAWAY tenants (vlv1, plus bare vlv-lc-* lifecycle rows).
//   npx tsx --env-file=.env.local scripts/_scratch/_live-verify.mts create | run [section...] | purge
// Never touches the demo tenant. Sessions are minted directly in the DB (no login, no email); no mail is sent on purpose.
import bcrypt from "bcryptjs";
import { randomBytes, randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { generate, generateSecret } from "otplib";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const { hashSessionToken } = await import("../../lib/auth/session-token");
const { issueStepUpToken } = await import("../../lib/guards/require-recent-mfa");
const { encrypt } = await import("../../lib/encryption");

const SUB = "vlv1";
const PORT = process.env.LIVE_PORT ?? "3300";
const BASE = `http://${SUB}.localhost:${PORT}`;
const ADMIN_BASE = `http://admin.localhost:${PORT}`;
const ROOT = `http://localhost:${PORT}`;
const PW = "Vlv-Test-9x!Qz";
const PLAT_EMAIL = "vlv-platform-owner@example.test";
const LC_PREFIX = "vlv-lc-";
const mode = process.argv[2];
const sections = process.argv.slice(3);
const want = (s: string) => sections.length === 0 || sections.includes(s);
const res: string[] = [];
const rec = (id: string, ok: boolean, name: string, ev = "") => {
  const l = `${ok ? "PASS" : "FAIL"} ${id} | ${name} | ${ev}`;
  res.push(l);
  console.log(l);
};
let n = 100;
async function call(base: string, path: string, o: { method?: string; body?: unknown; cookie?: string; raw?: string; ctype?: string; headers?: Record<string, string> } = {}) {
  n++;
  const headers: Record<string, string> = { origin: base, "x-forwarded-for": `10.77.${(n >> 8) & 255}.${n & 255}`, ...(o.headers ?? {}) };
  if (o.body !== undefined || o.raw !== undefined) headers["content-type"] = o.ctype ?? "application/json";
  if (o.cookie) headers.cookie = o.cookie;
  const r = await fetch(base + path, { method: o.method ?? "GET", redirect: "manual", headers, body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, text, json, loc: r.headers.get("location") };
}
const words = (k: number) => Array.from({ length: k }, (_, i) => `word${i}`).join(" ");

let CTX: string | null = null; // tenant id for RLS reads (null = platform)
const withAny = <T,>(_uid: string, fn: (tx: any) => Promise<T>): Promise<T> => (CTX ? withTenantContext(CTX, fn) : withPlatformContext(fn));
async function mint(userId: string, extra: Record<string, unknown> = {}) {
  const raw = randomBytes(32).toString("base64url");
  const u = await withAny(userId, (tx) => tx.user.findUniqueOrThrow({ where: { id: userId }, select: { sessionVersion: true } }));
  await prisma.session.create({ data: { sessionToken: hashSessionToken(raw), userId, expires: new Date(Date.now() + 2 * 3600e3), sessionVersionAtCreation: u.sessionVersion, ...extra } as any });
  return raw;
}
const tenantCookie = async (uid: string) => `agrosphere.tenant-session-token=${await mint(uid)}`;

const LC: Record<string, Record<string, unknown>> = {
  pdel: { status: "pending", pendingSince: new Date(), deletedAt: new Date(), deletionRecoveryExpiresAt: new Date(Date.now() + 20 * 864e5), subdomainRetired: true },
  pdel2: { status: "pending", pendingSince: new Date(), deletedAt: new Date(), deletionRecoveryExpiresAt: new Date(Date.now() + 20 * 864e5), subdomainRetired: true },
  del: { status: "active", deletedAt: new Date(), deletionRecoveryExpiresAt: new Date(Date.now() + 20 * 864e5), subdomainRetired: true },
};

try {
  if (mode === "create") {
    const existing = await prisma.tenant.findUnique({ where: { subdomain: SUB }, select: { id: true } });
    const tenantId = existing?.id ?? (await provisionDemoTenant({ subdomain: SUB, trigger: "test" })).tenantId;
    console.log("tenant", tenantId, existing ? "(existing)" : "(created)");
    const owner = await withTenantContext(tenantId, (tx) => tx.user.findFirstOrThrow({ where: { tenantId, roles: { has: "tenant_owner" } }, select: { id: true, email: true } }));
    const ownerTotp = generateSecret();
    await withTenantContext(tenantId, async (tx) => {
      await tx.user.update({ where: { id: owner.id }, data: { mfaEnabled: true, mfaSecret: encrypt(ownerTotp) } });
      await tx.user.deleteMany({ where: { tenantId, email: "vlv-admin@example.test" } });
      await tx.user.create({ data: { tenantId, roles: ["tenant_admin"], name: "VLV Admin", email: "vlv-admin@example.test", passwordHash: await bcrypt.hash(PW, 4), emailVerified: new Date() } });
    });
    await prisma.tenant.update({ where: { id: tenantId }, data: { plan: "business", chatbotEnabled: true }, select: { id: true } });
    for (const [k, extra] of Object.entries(LC)) {
      await prisma.tenant.deleteMany({ where: { subdomain: LC_PREFIX + k } });
      await prisma.tenant.create({ data: { name: `VLV ${k}`, subdomain: LC_PREFIX + k, businessCategory: "Synthetic test data", plan: "standard", ownerName: "VLV Owner", ownerEmail: "delivered@resend.dev", ...extra } as never });
    }
    const totp = generateSecret();
    await withPlatformContext(async (tx) => {
      await tx.user.deleteMany({ where: { tenantId: null, email: PLAT_EMAIL } });
      await tx.user.create({ data: { tenantId: null, roles: ["platform_owner"], name: "VLV Platform", email: PLAT_EMAIL, passwordHash: await bcrypt.hash(PW, 4), emailVerified: new Date(), mfaEnabled: true, mfaSecret: encrypt(totp) } });
    });
    const fs = await import("node:fs");
    fs.writeFileSync(process.env.VLV_SECRETS ?? "vlv-secrets.json", JSON.stringify({ ownerTotp }));
    console.log("create done");
  } else if (mode === "purge") {
    await deleteThrowawayDemoTenant(SUB).catch((e: any) => console.error("cleanup failed", String(e).slice(0, 300)));
    await prisma.tenant.deleteMany({ where: { subdomain: { startsWith: LC_PREFIX } } }).catch((e: any) => console.error("lc cleanup", String(e).slice(0, 200)));
    await withPlatformContext(async (tx) => {
      const us = await tx.user.findMany({ where: { tenantId: null, email: PLAT_EMAIL }, select: { id: true } });
      const ids = us.map((u) => u.id);
      await tx.session.deleteMany({ where: { userId: { in: ids } } });
      await tx.user.deleteMany({ where: { id: { in: ids } } });
    }).catch((e: any) => console.error("platform cleanup:", String(e).slice(0, 300)));
    await prisma.tenantApplicationDraft.deleteMany({ where: { ownerEmail: { contains: "vlvdraft" } } });
    console.log("LEFTOVER vlv1 tenants:", await prisma.tenant.count({ where: { subdomain: SUB } }), "lc:", await prisma.tenant.count({ where: { subdomain: { startsWith: LC_PREFIX } } }), "platform users:", await prisma.user.count({ where: { email: PLAT_EMAIL } }), "drafts:", await prisma.tenantApplicationDraft.count({ where: { ownerEmail: { contains: "vlvdraft" } } }));
  } else if (mode === "run") {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: SUB }, select: { id: true, plan: true } });
    const tenantId = t.id;
    const TX = <T,>(fn: (tx: any) => Promise<T>) => withTenantContext(tenantId, fn);
    CTX = tenantId;
    const owner = await TX((tx) => tx.user.findFirstOrThrow({ where: { tenantId, roles: { has: "tenant_owner" } }, select: { id: true, email: true, name: true } }));
    const admin = await TX((tx) => tx.user.findFirstOrThrow({ where: { tenantId, email: "vlv-admin@example.test" }, select: { id: true } }));
    const ownerCookie = await tenantCookie(owner.id);
    const sample = await withTenantContext(tenantId, (tx) => tx.product.findFirstOrThrow({ where: { tenantId, id: { startsWith: "dm_" }, archivedAt: null }, orderBy: { id: "asc" } }));
    const catId = sample.categoryId;
    const me = `vlv${Date.now().toString(36)}`;
    const mkProduct = (over: Record<string, unknown>) =>
      withTenantContext(tenantId, (tx) => tx.product.create({ data: { tenantId, categoryId: catId, name: `VLV ${me}`, description: words(25), price: 10, stock: 10, images: [], ...over } as any }));
    const productBody = (p: any, over: Record<string, unknown> = {}) => ({
      name: p.name, description: p.description, categoryId: p.categoryId, price: Number(p.price), currency: p.currency, images: p.images, stock: p.stock,
      lowStockThreshold: p.lowStockThreshold, sku: p.sku, roleTag: p.roleTag, regulatoryClass: p.regulatoryClass, approvedLabelUrl: p.approvedLabelUrl,
      requiresApplicatorCredential: p.requiresApplicatorCredential, isActive: p.isActive, ...over,
    });

    if (want("d001")) {
      const p = await mkProduct({ name: "</script>x", description: words(30) });
      const pg = await call(BASE, `/products/${p.id}`);
      const blocks = [...pg.text.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
      let parsedOk = 0; let escaped = 0; let nameSeen = 0;
      for (const b of blocks) { try { const j = JSON.parse(b); parsedOk++; if (b.includes("\\u003c")) escaped++; if (JSON.stringify(j).includes("</script>x")) nameSeen++; } catch { /* */ } }
      const rawBreak = pg.text.includes("</script>x");
      rec("D-001", pg.status === 200 && blocks.length >= 2 && parsedOk === blocks.length && escaped >= 2 && !rawBreak && nameSeen >= 1, "JSON-LD escapes < in product name", `status=${pg.status} ldBlocks=${blocks.length} parsed=${parsedOk} blocksWith\\u003c=${escaped} nameRoundTrips=${nameSeen} rawBreakoutInHtml=${rawBreak}`);
    }

    if (want("d003")) {
      await prisma.tenantApplicationDraft.deleteMany({ where: { ownerEmail: { contains: "vlvdraft" } } });
      const d = await prisma.tenantApplicationDraft.create({ data: { draftToken: "vlv-old-" + randomUUID(), ownerEmail: "Vlvdraft.MixedCase@Example.test", companyName: "VLV Draft" } });
      const before = d.draftToken;
      const r = await call(ROOT, "/api/get-started/resend-draft-link", { method: "POST", body: { email: "  vlvdraft.mixedcase@example.TEST " } });
      let after = before;
      for (let i = 0; i < 12 && after === before; i++) { await new Promise((x) => setTimeout(x, 1500)); after = (await prisma.tenantApplicationDraft.findUniqueOrThrow({ where: { id: d.id } })).draftToken; }
      const r2 = await call(ROOT, "/api/get-started/resend-draft-link", { method: "POST", body: { email: "nobody-vlvdraft@example.test" } });
      rec("D-003", r.status === 200 && after !== before && r2.status === 200 && r.json?.message === r2.json?.message, "differently cased + padded email finds the draft (token rotated), unknown email same response", `status=${r.status}/${r2.status} tokenRotated=${after !== before} sameBody=${r.json?.message === r2.json?.message}`);
      await prisma.tenantApplicationDraft.deleteMany({ where: { id: d.id } });
    }

    if (want("seeded")) {
      const wc = sample.description.trim().split(/\s+/).length;
      const stock0 = sample.stock;
      const p1 = await call(BASE, `/api/dashboard/products/${sample.id}`, { method: "PATCH", cookie: ownerCookie, body: productBody(sample, { price: 123.45 }) });
      const row1 = await TX((tx) => tx.product.findUniqueOrThrow({ where: { id: sample.id } }));
      rec("C-010/D-007", wc < 20 && p1.status === 200 && Number(row1.price) === 123.45, "PATCH price on seeded short-description product", `descWords=${wc} status=${p1.status} price=${row1.price} body=${p1.text.slice(0, 120)}`);
      const p2 = await call(BASE, `/api/dashboard/products/${sample.id}`, { method: "PATCH", cookie: ownerCookie, body: productBody(sample, { price: 123.45, isActive: false }) });
      const row2 = await TX((tx) => tx.product.findUniqueOrThrow({ where: { id: sample.id } }));
      rec("C-010/D-007", p2.status === 200 && row2.isActive === false, "PATCH unpublish seeded product", `status=${p2.status} isActive=${row2.isActive} ${p2.text.slice(0, 100)}`);
      const p3 = await call(BASE, `/api/dashboard/products/${sample.id}`, { method: "PATCH", cookie: ownerCookie, body: productBody(sample, { isActive: true, stock: "5", lowStockThreshold: "2" }) });
      const row3 = await TX((tx) => tx.product.findUniqueOrThrow({ where: { id: sample.id } }));
      rec("D-006", p3.status === 200 && row3.lowStockThreshold === 2, "PATCH with string stock '5' / threshold '2' accepted (stock itself is owned by the restock route, left unchanged)", `status=${p3.status} stock=${row3.stock} (was ${stock0}) thr=${row3.lowStockThreshold} ${p3.text.slice(0, 100)}`);
      const p4 = await call(BASE, `/api/dashboard/products/${sample.id}`, { method: "PATCH", cookie: ownerCookie, body: productBody(sample, { stock: null }) });
      const p5 = await call(BASE, `/api/dashboard/products/${sample.id}`, { method: "PATCH", cookie: ownerCookie, body: productBody(sample, { stock: "" }) });
      const row4 = await TX((tx) => tx.product.findUniqueOrThrow({ where: { id: sample.id } }));
      rec("C-004", p4.status === 400 && p5.status === 400 && row4.stock === stock0, "stock null and '' rejected, stock unchanged", `null=${p4.status} empty=${p5.status} stock=${row4.stock}`);
      const p6 = await call(BASE, `/api/dashboard/products/${sample.id}`, { method: "PATCH", cookie: ownerCookie, body: productBody(sample, { description: "too short" }) });
      rec("C-010", p6.status === 400, "changing description to <20 words still rejected on edit", `status=${p6.status}`);
    }

    if (want("c002")) {
      const cloud = process.env.CLOUDINARY_CLOUD_NAME;
      const own = `https://res.cloudinary.com/${cloud}/image/upload/v1/agrosphere/${tenantId}/products/x.png`;
      const { CATEGORY_ICON_NAME_LIST } = await import("../../lib/category-icons");
      const icon = CATEGORY_ICON_NAME_LIST[0];
      const base = (over: Record<string, unknown>) => ({ name: `VLV c002 ${me}${Math.random().toString(36).slice(2, 6)}`, description: words(25), categoryId: catId, price: 5, currency: "USD", images: [own], stock: "3", lowStockThreshold: "1", regulatoryClass: "general_use", requiresApplicatorCredential: false, isActive: true, ...over });
      const a = await call(BASE, "/api/dashboard/products", { method: "POST", cookie: ownerCookie, body: base({ images: ["https://evil.example.com/track.png"] }) });
      rec("C-002", a.status === 400, "external https image URL rejected", `status=${a.status} ${a.text.slice(0, 140)}`);
      const b = await call(BASE, "/api/dashboard/products", { method: "POST", cookie: ownerCookie, body: base({ images: [`https://res.cloudinary.com/${cloud}/image/upload/v1/agrosphere/OTHERTENANTID123/products/x.png`] }) });
      rec("C-002", b.status === 400, "another tenant's Cloudinary URL rejected", `status=${b.status} ${b.text.slice(0, 140)}`);
      const c = await call(BASE, "/api/dashboard/products", { method: "POST", cookie: ownerCookie, body: base({}) });
      const created = c.json?.product?.id ? await TX((tx) => tx.product.findUniqueOrThrow({ where: { id: c.json.product.id } })) : null;
      rec("C-002", c.status === 201, "own-tenant Cloudinary URL accepted (control)", `status=${c.status} ${c.text.slice(0, 100)}`);
      rec("D-006", c.status === 201 && (created as any)?.stock === 3 && (created as any)?.lowStockThreshold === 1, "create with digit-string stock '3' / threshold '1' stores 3 / 1", `stock=${(created as any)?.stock} thr=${(created as any)?.lowStockThreshold}`);
      const cat = await call(BASE, "/api/dashboard/categories", { method: "POST", cookie: ownerCookie, body: { name: `VLV cat ${me}`, icon, image: "https://evil.example.com/c.png" } });
      rec("C-002", cat.status === 400, "category external image rejected", `status=${cat.status} ${cat.text.slice(0, 120)}`);
      const nul = await call(BASE, "/api/dashboard/products", { method: "POST", cookie: ownerCookie, body: base({ name: "a\u0000b" }) });
      rec("C-003", nul.status === 400 && nul.json?.error !== "internal_error", "NUL in product name -> 400", `status=${nul.status} ${nul.text.slice(0, 120)}`);
      const nul2 = await call(BASE, "/api/dashboard/products", { method: "POST", cookie: ownerCookie, body: base({ description: words(25) + "\u0000" }) });
      rec("C-003", nul2.status === 400, "NUL in product description -> 400", `status=${nul2.status}`);
      const nul3 = await call(BASE, "/api/dashboard/categories", { method: "POST", cookie: ownerCookie, body: { name: "cat\u0000x", icon } });
      rec("C-003", nul3.status === 400, "NUL in category name -> 400", `status=${nul3.status} ${nul3.text.slice(0, 100)}`);
    }

    if (want("c001")) {
      const tag = `VLVLS${me}`;
      await mkProduct({ name: `${tag}-a-out-active`, stock: 0, lowStockThreshold: 5 });
      await mkProduct({ name: `${tag}-b-low-active`, stock: 3, lowStockThreshold: 5 });
      await mkProduct({ name: `${tag}-c-low-inactive`, stock: 2, lowStockThreshold: 5, isActive: false });
      await mkProduct({ name: `${tag}-d-low-archived`, stock: 2, lowStockThreshold: 5, archivedAt: new Date() });
      await mkProduct({ name: `${tag}-e-fine`, stock: 50, lowStockThreshold: 5 });
      const list = await call(BASE, `/api/dashboard/products?page=1&pageSize=100&stock=low_stock&q=${tag}`, { cookie: ownerCookie });
      const exp = await call(BASE, `/api/dashboard/products/export?stock=low_stock&search=${tag}`, { cookie: ownerCookie });
      const listNames: string[] = (list.json?.products ?? []).map((p: any) => p.name).filter((x: string) => x.startsWith(tag)).sort();
      const expNames = [...exp.text.matchAll(new RegExp(`${tag}-[a-z0-9-]+`, "g"))].map((m) => m[0]).filter((v, i, a) => a.indexOf(v) === i).sort();
      const expected = [`${tag}-a-out-active`, `${tag}-b-low-active`].sort();
      rec("C-001", JSON.stringify(listNames) === JSON.stringify(expNames) && JSON.stringify(expNames) === JSON.stringify(expected), "export ?stock=low_stock equals list", `list=${listNames.join(",")} export=${expNames.join(",")} statuses=${list.status}/${exp.status}`);
    }

    if (want("tz")) {
      const put = (tz: string) => call(BASE, "/api/dashboard/settings/timezone", { method: "PUT", cookie: ownerCookie, body: { timezone: tz } });
      const bad = [];
      for (const tz of ["+05:00", "-08:00", "+05", "+0530", "UTC+5"]) bad.push(`${tz}=${(await put(tz)).status}`);
      const good = await put("Asia/Karachi");
      rec("C-006", bad.every((s) => s.endsWith("=400")) && good.status === 200, "offset timezones rejected, IANA zone accepted", `${bad.join(" ")} Asia/Karachi=${good.status}`);
      const mkCust = (email: string, at: string) => withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: ["customer"], name: email, email, passwordHash: "x", createdAt: new Date(at) }, select: { id: true } }));
      await mkCust(`vlv-cust-a-${me}@example.test`, "2026-03-10T20:00:00Z"); // 2026-03-11 01:00 Karachi
      await mkCust(`vlv-cust-b-${me}@example.test`, "2026-03-11T20:00:00Z"); // 2026-03-12 01:00 Karachi
      const cl = await call(BASE, `/api/dashboard/customers?from=2026-03-11&to=2026-03-11&q=vlv-cust-`, { cookie: ownerCookie });
      const emails: string[] = (cl.json?.customers ?? []).map((c: any) => c.email);
      rec("C-005", cl.status === 200 && emails.includes(`vlv-cust-a-${me}@example.test`) && !emails.includes(`vlv-cust-b-${me}@example.test`), "customers date filter uses tenant-local day (Asia/Karachi)", `status=${cl.status} got=${emails.join(",")}`);
      const mkAud = (tid: string, at: string) => withTenantContext(tenantId, (tx) => tx.auditLog.create({ data: { tenantId, actorUserId: owner.id, actorNameSnapshot: "VLV actor", action: "product_created", targetType: "Product", targetId: tid, metadata: {}, createdAt: new Date(at) }, select: { id: true } }));
      const aA = await mkAud(`vlvaudA${me}`, "2026-03-10T20:00:00Z");
      const aB = await mkAud(`vlvaudB${me}`, "2026-03-11T20:00:00Z");
      const al = await call(BASE, `/api/dashboard/audit?from=2026-03-11&to=2026-03-11&limit=100`, { cookie: ownerCookie });
      rec("C-011", al.status === 200 && al.text.includes(aA.id) && !al.text.includes(aB.id), "audit-log date filter uses tenant-local day (Asia/Karachi)", `status=${al.status} hasA=${al.text.includes(aA.id)} hasB=${al.text.includes(aB.id)}`);
    }

    if (want("staff")) {
      const mk = (email: string) => withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: ["order_manager"], name: email, email, passwordHash: "x", emailVerified: new Date() }, select: { id: true } }));
      const target = await mk(`vlv-staff-${me}@example.test`);
      await mk(`vlv-staff2-${me}@example.test`);
      await prisma.tenant.update({ where: { id: tenantId }, data: { staffSeatsUsed: 4 }, select: { id: true } });
      const results = await Promise.all(Array.from({ length: 6 }, () => call(BASE, `/api/dashboard/staff/${target.id}`, { method: "DELETE", cookie: ownerCookie })));
      const st = results.map((r) => r.status).sort();
      const seats = (await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { staffSeatsUsed: true } })).staffSeatsUsed;
      const rolesAfter = (await TX((tx) => tx.user.findUniqueOrThrow({ where: { id: target.id } }))).roles;
      rec("C-007/B-006", JSON.stringify(st) === JSON.stringify([200, 404, 404, 404, 404, 404]) && seats === 3 && rolesAfter.length === 0, "6 parallel staff DELETE: one 200, five 404, seats 4 -> 3", `statuses=${st.join(",")} seats=${seats} rolesAfter=${JSON.stringify(rolesAfter)}`);
    }

    if (want("c013")) {
      const mkT = (status: string) => withTenantContext(tenantId, (tx) => tx.supportTicket.create({ data: { tenantId, type: "tenant_support", status: status as any, submittedBy: owner.email, subject: `VLV ticket ${me}`, body: "vlv body vlv body", submittedByUserId: owner.id }, select: { id: true } }));
      const closed = await mkT("closed");
      const r = await call(BASE, `/api/dashboard/support/${closed.id}/replies`, { method: "POST", cookie: ownerCookie, body: { body: "late reply on a closed ticket" } });
      const cnt = await TX((tx) => tx.ticketReply.count({ where: { ticketId: closed.id } }));
      rec("C-013", r.status === 409 && r.json?.error === "ticket_closed" && cnt === 0, "reply on closed ticket rejected, no reply row", `status=${r.status} error=${r.json?.error} replies=${cnt}`);
    }

    if (want("orders")) {
      const cust = await withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: ["customer"], name: "VLV Buyer", email: `vlv-buyer-${me}@example.test`, passwordHash: "x" }, select: { id: true } }));
      const mkO = (status: string, extra: Record<string, unknown> = {}) =>
        withTenantContext(tenantId, (tx) => tx.order.create({
          data: { tenantId, customerId: cust.id, status: status as any, subtotal: 100, tax: 0, total: 100, applicationFeeAmount: 3.2, shippingAddress: { fullName: "VLV ship" }, items: { create: [{ productId: sample.id, name: "p", price: 100, quantity: 1 }] }, ...extra } as any,
          select: { id: true },
        }));
      const fin = async () => call(BASE, "/api/dashboard/finance/overview?range=30d", { cookie: ownerCookie });
      const f0 = await fin();
      const find = (o: any, k: string): number | null => { if (!o || typeof o !== "object") return null; if (k in o && typeof o[k] === "number") return o[k]; for (const v of Object.values(o)) { const r = find(v, k); if (r !== null) return r; } return null; };
      const fees0 = find(f0.json, "stripeFees");
      const oPend = await mkO("pending");
      const oPaid = await mkO("payment_confirmed", { stripePaymentIntentId: `pi_vlv_paid_${me}` });
      await mkO("cancelled", { stripePaymentIntentId: `pi_vlv_canc_${me}`, applicationFeeAmount: 0.7, subtotal: 15, total: 15, cancelledBy: "staff" });
      const oOver = await mkO("payment_confirmed_oversold", { stripePaymentIntentId: `pi_vlv_over_${me}` });
      const csv = await call(BASE, "/api/dashboard/orders/export", { cookie: ownerCookie });
      const lines = csv.text.replace(/^﻿/, "").split(/\r?\n/);
      const header = lines[0].split(",");
      const iFee = header.indexOf("stripe_fee"); const iNet = header.indexOf("net_amount");
      const row = (id: string) => lines.find((l) => l.includes(id))?.split(",") ?? [];
      const rp = row(oPend.id); const rpaid = row(oPaid.id);
      rec("A-007", csv.status === 200 && iFee > 0 && rp[iFee] === "0.00" && rp[iNet] === "0.00" && rpaid[iFee] === "3.20" && rpaid[iNet] === "96.80", "order CSV: unpaid order fee/net 0.00; paid order 3.20/96.80", `status=${csv.status} pending(fee,net)=${rp[iFee]},${rp[iNet]} paid=${rpaid[iFee]},${rpaid[iNet]} header=${header.join("|").slice(0, 120)}`);
      const tr = await call(BASE, `/api/dashboard/orders/${oOver.id}/transition`, { method: "POST", cookie: ownerCookie, body: { toStatus: "payment_confirmed" } });
      const sAfter = (await TX((tx) => tx.order.findUniqueOrThrow({ where: { id: oOver.id } }))).status;
      rec("A-011", tr.status === 409 && tr.json?.error === "invalid_transition" && sAfter === "payment_confirmed_oversold", "staff oversold -> payment_confirmed rejected 409", `status=${tr.status} error=${tr.json?.error} orderStatus=${sAfter}`);
      const f1 = await fin();
      const fees1 = find(f1.json, "stripeFees");
      const delta = fees0 !== null && fees1 !== null ? Math.round((fees1 - fees0) * 100) / 100 : null;
      rec("A-012", delta === 7.1, "Finance fees count paid + paid-then-cancelled + oversold (3.20+0.70+3.20), not pending", `fees before=${fees0} after=${fees1} delta=${delta} (expect 7.10) status=${f0.status}/${f1.status}`);
    }

    if (want("c012")) {
      const { resolveStorageCapBytes } = await import("../../lib/storage-quota");
      const cap = await resolveStorageCapBytes(tenantId);
      const W = 24, H = 24; const raw = Buffer.alloc((W * 4 + 1) * H);
      for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; for (let x = 0; x < W * 4; x++) raw[y * (W * 4 + 1) + 1 + x] = Math.floor(Math.random() * 256); }
      const crcTable = Array.from({ length: 256 }, (_, k) => { let c = k; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
      const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
      const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
      const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
      const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
      const size = png.length;
      const used = BigInt(cap ?? 0) - BigInt(Math.floor(size * 1.5));
      await prisma.tenant.update({ where: { id: tenantId }, data: { storageUsedBytes: used }, select: { id: true } });
      const up = () => { const fd = new FormData(); fd.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "vlv.png"); n++; return fetch(`${BASE}/api/dashboard/products/upload-image`, { method: "POST", headers: { origin: BASE, cookie: ownerCookie, "x-forwarded-for": `10.78.0.${n & 255}` }, body: fd }).then(async (r) => ({ status: r.status, text: await r.text() })); };
      const rs = await Promise.all(Array.from({ length: 5 }, up));
      const st = rs.map((r) => r.status).sort();
      const after = (await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { storageUsedBytes: true } })).storageUsedBytes;
      const ok = rs.filter((r) => r.status === 200).length; const conflict = rs.filter((r) => r.status === 409).length;
      rec("C-012", ok === 1 && conflict === 4 && after <= BigInt(cap ?? 0), "5 parallel uploads with room for one: exactly one 200, rest 409, used <= cap", `statuses=${st.join(",")} fileBytes=${size} cap=${cap} usedBefore=${used} usedAfter=${after} msg=${rs.find((r) => r.status === 409)?.text.slice(0, 90)}`);
      await prisma.tenant.update({ where: { id: tenantId }, data: { storageUsedBytes: 0n }, select: { id: true } });
    }

    if (want("b007") || want("b004")) {
      CTX = null;
      const plat = await withPlatformContext((tx) => tx.user.findFirstOrThrow({ where: { tenantId: null, email: PLAT_EMAIL }, select: { id: true } }));
      const rawP = await mint(plat.id, { mfaVerifiedAt: new Date() });
      const stepUp = issueStepUpToken(plat.id, hashSessionToken(rawP));
      const pc = `agrosphere.platform-session-token=${rawP}; agrosphere.platform-mfa-stepup=${stepUp}`;
      if (want("b007")) {
        const lc = async (k: string) => (await prisma.tenant.findUniqueOrThrow({ where: { subdomain: LC_PREFIX + k }, select: { id: true } })).id;
        const checklist = { trademark: true, registry: true, regulatory: true };
        const pdel = await lc("pdel"); const del = await lc("del"); const pdel2 = await lc("pdel2");
        const ap = await call(ADMIN_BASE, `/api/super-admin/tenants/${pdel}/approve`, { method: "POST", cookie: pc, body: { checklist } });
        const stA = (await prisma.tenant.findUniqueOrThrow({ where: { id: pdel } })).status;
        const ownersA = await withPlatformContext((tx) => tx.user.count({ where: { tenantId: pdel } }));
        rec("B-007", ap.status === 409 && stA === "pending" && ownersA === 0, "approve on soft-deleted pending tenant refused, status stays pending, no owner created", `status=${ap.status} ${ap.text.slice(0, 120)} tenantStatus=${stA} users=${ownersA}`);
        const rj = await call(ADMIN_BASE, `/api/super-admin/tenants/${pdel2}/reject`, { method: "POST", cookie: pc, body: { reason: "Synthetic live verification reject reason." } });
        const stR = (await prisma.tenant.findUniqueOrThrow({ where: { id: pdel2 } })).status;
        rec("B-007", rj.status === 409 && stR === "pending", "reject on soft-deleted pending tenant refused", `status=${rj.status} ${rj.text.slice(0, 120)} tenantStatus=${stR}`);
        const ri = await call(ADMIN_BASE, `/api/super-admin/tenants/${del}/resend-invite`, { method: "POST", cookie: pc, body: {} });
        rec("B-007", ri.status === 409 && ri.json?.error === "tenant_deleted", "resend-invite on deleted tenant -> 409 tenant_deleted", `status=${ri.status} error=${ri.json?.error}`);
      }
      if (want("b004")) {
        const fs = await import("node:fs");
        const secret = JSON.parse(fs.readFileSync(process.env.VLV_SECRETS ?? "vlv-secrets.json", "utf8")).ownerTotp as string;
        const code = await generate({ secret });
        const tr = await call(BASE, "/api/dashboard/staff/transfer-ownership", { method: "POST", cookie: ownerCookie, body: { targetUserId: admin.id, mfaCode: code } });
        const tn = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { ownerEmail: true, ownerName: true } });
        const adminRoles = (await TX((tx) => tx.user.findUniqueOrThrow({ where: { id: admin.id }, select: { roles: true } }))).roles;
        rec("B-004", tr.status === 200 && tn.ownerEmail === "vlv-admin@example.test" && adminRoles.includes("tenant_owner"), "ownership transfer updates Tenant.ownerEmail/ownerName", `status=${tr.status} ${tr.text.slice(0, 100)} ownerEmail=${tn.ownerEmail} ownerName=${tn.ownerName} newOwnerRoles=${JSON.stringify(adminRoles)}`);
      }
    }
    console.log("\n=== SUMMARY ===\n" + res.join("\n"));
  } else console.log("usage: create | run [d001 d003 seeded c002 c001 tz staff c013 orders c012 b007 b004] | purge");
} finally {
  await prisma.$disconnect();
}
