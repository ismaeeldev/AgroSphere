const { prisma } = await import("../../lib/prisma");
const t = await prisma.tenant.findUnique({ where: { subdomain: "aucc2" }, select: { plan: true, staffSeatsUsed: true, staffSeatCap: true } }); console.log(t);
const o = await prisma.order.findMany({ where: { tenant: { subdomain: "aucc2" }, id: { in: ["dm_aucc2_ord_02"] } }, select: { id: true, status: true, refundedAmount: true, refundPendingAt: true, stripePaymentIntentId: true } }); console.log(o);
await prisma.$disconnect();
