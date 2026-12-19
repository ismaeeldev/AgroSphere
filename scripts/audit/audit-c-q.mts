const { prisma } = await import("../../lib/prisma");
const r = await prisma.platformEmailLog.findMany({ orderBy: { createdAt: "desc" }, take: 5 });
console.log(JSON.stringify(r.map((x) => [x.toMaskedEmail ?? (x as any).toMasked, x.subject, x.status, x.errorName, x.createdAt])));
await prisma.$disconnect();
