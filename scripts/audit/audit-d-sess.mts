const { prisma } = await import("../../lib/prisma");
const r = await prisma.$queryRaw<unknown[]>`SELECT s."expires", s."userId", u.email FROM "Session" s JOIN "User" u ON u.id = s."userId" WHERE u.email IN ('owner@auditd2.test','cust@auditd2.test')`;
console.log(JSON.stringify(r));
const c = await prisma.$queryRaw<unknown[]>`SELECT count(*)::int FROM "Session"`;
console.log(JSON.stringify(c));
await prisma.$disconnect();
