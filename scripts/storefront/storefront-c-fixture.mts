// DEV-ONLY: flips the SF-C storefront states on the throwaway tenant (default sflite; NEVER demo). Usage:
//   npx tsx --env-file=.env.local scripts/storefront/storefront-c-fixture.mts <announce|expired|close|clear|empty|restore> [subdomain]
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { revalidateTag } = await import("next/cache").catch(() => ({ revalidateTag: () => {} }));
const mode = process.argv[2];
const sub = process.argv[3] ?? "sflite";
if (!/^sf[a-z0-9]+$/.test(sub)) throw new Error("refusing: only sf* throwaway tenants");
const t = await prisma.tenant.findUnique({ where: { subdomain: sub }, select: { id: true } });
if (!t) throw new Error("no tenant " + sub);
const day = 86_400_000;
const none = { announcementText: null, announcementLink: null, announcementEndsAt: null, storeClosedMessage: null };
try {
  if (mode === "announce") await prisma.tenant.update({ where: { id: t.id }, data: { ...none, announcementText: "Free delivery on orders this week", announcementLink: "/products", announcementEndsAt: new Date(Date.now() + 2 * day) } });
  else if (mode === "expired") await prisma.tenant.update({ where: { id: t.id }, data: { ...none, announcementText: "Old offer", announcementEndsAt: new Date(Date.now() - day) } });
  else if (mode === "close") await prisma.tenant.update({ where: { id: t.id }, data: { ...none, storeClosedMessage: "Closed for the holiday, back on Monday" } });
  else if (mode === "clear") await prisma.tenant.update({ where: { id: t.id }, data: none });
  else if (mode === "empty") await withTenantContext(t.id, (tx) => tx.product.updateMany({ where: { tenantId: t.id }, data: { isActive: false } }));
  else if (mode === "restore") await withTenantContext(t.id, (tx) => tx.product.updateMany({ where: { tenantId: t.id }, data: { isActive: true } }));
  else throw new Error("usage: announce|expired|close|clear|empty|restore [sf-subdomain]");
  console.log("ok", mode, sub, "(storefront caches: policies 60 s, readiness 30 s, chrome 60 s)");
} finally {
  await prisma.$disconnect();
}
