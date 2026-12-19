// A2/SD-417: one-time, idempotent backfill. Encrypts plaintext Tenant.stripeConnectAccountId and fills the blind index.
//   npx tsx --env-file=.env.local scripts/db/a2-encrypt-connect-ids.mts [--dry-run]
const { prisma } = await import("../../lib/prisma");
const { accountIdColumns, accountIdHash, decryptAccountId, isEncryptedAccountId } = await import("../../lib/stripe/connect-account-crypto");
const dry = process.argv.includes("--dry-run");
const rows = await prisma.$queryRaw<{ id: string; v: string; h: string | null }[]>`SELECT id, "stripeConnectAccountId" AS v, "stripeConnectAccountIdHash" AS h FROM "Tenant" WHERE "stripeConnectAccountId" IS NOT NULL`;
let enc = 0, hashed = 0;
for (const r of rows) {
  if (!isEncryptedAccountId(r.v)) { if (!dry) await prisma.tenant.update({ where: { id: r.id }, data: accountIdColumns(r.v) }); enc++; }
  else if (!r.h) { if (!dry) await prisma.tenant.update({ where: { id: r.id }, data: { stripeConnectAccountIdHash: accountIdHash(decryptAccountId(r.v)!) } }); hashed++; }
}
console.log(JSON.stringify({ total: rows.length, encrypted: enc, hashBackfilled: hashed, dry }));
await prisma.$disconnect();
