// SD-417 regression: Connect account id is ciphertext at rest, decrypts on read, legacy plaintext still reads, blind-index lookup works.
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const c = await import("../../lib/stripe/connect-account-crypto");
const sub = "a2enc" + Date.now().toString(36);
const id = await createTenant(sub, "standard", "A2 Enc Test");
try {
  const acct = "acct_A2TEST" + Date.now();
  await prisma.tenant.update({ where: { id }, data: c.accountIdColumns(acct) });
  const raw = (await prisma.$queryRaw<{ v: string }[]>`SELECT "stripeConnectAccountId" AS v FROM "Tenant" WHERE id = ${id}`)[0].v;
  assert.ok(raw.startsWith("enc1:") && !raw.includes(acct), "stored value must be ciphertext");
  assert.equal(c.decryptAccountId(raw), acct);
  assert.equal((await prisma.tenant.findFirst({ where: c.accountIdWhere(acct), select: { id: true } }))?.id, id);
  assert.equal(await prisma.tenant.findFirst({ where: c.accountIdWhere(acct + "x"), select: { id: true } }), null);
  // legacy plaintext row remains readable and findable
  const legacy = "acct_LEGACY" + Date.now();
  await prisma.tenant.update({ where: { id }, data: { stripeConnectAccountId: legacy, stripeConnectAccountIdHash: null } });
  assert.equal(c.decryptAccountId(legacy), legacy);
  assert.equal((await prisma.tenant.findFirst({ where: c.accountIdWhere(legacy), select: { id: true } }))?.id, id);
  assert.equal(c.accountIdHash(acct), c.accountIdHash(acct));
  console.log("PASS SD-417 connect id encryption");
} finally { await purgeTenant(id); await prisma.$disconnect(); }
