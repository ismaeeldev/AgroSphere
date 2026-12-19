import { purgeTenant } from "../helpers/r12i.mts";
const { prisma } = await import("../../lib/prisma");
const tag = process.argv[2];
const ts = await prisma.tenant.findMany({ where: { subdomain: { startsWith: tag + "-" }, isDemo: false, createdAt: { lt: new Date(Date.now() - 30 * 60_000) } }, select: { id: true, subdomain: true } });
console.log("found", ts.map((t) => t.subdomain).join(","));
for (const t of ts) await purgeTenant(t.id);
console.log("left", await prisma.tenant.count({ where: { subdomain: { startsWith: tag + "-" } } }));
await prisma.$disconnect();
