// DEV-ONLY (audit B): lists every table with a "tenantId" column and whether lib/inngest/functions/tenant-deletion-expiry.ts mentions its Prisma delegate.
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
try {
  const rows = await prisma.$queryRaw<{ table_name: string }[]>`SELECT DISTINCT table_name::text AS table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenantId' ORDER BY 1`;
  const src = readFileSync("lib/inngest/functions/tenant-deletion-expiry.ts", "utf8");
  for (const { table_name: t } of rows) {
    const delegate = t[0].toLowerCase() + t.slice(1);
    const mentioned = src.includes(`tx.${delegate}.`) || src.includes(`"${t}"`);
    console.log(mentioned ? "covered " : "MISSING ", t);
  }
} finally { await prisma.$disconnect(); }
