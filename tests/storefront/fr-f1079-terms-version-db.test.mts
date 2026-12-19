import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTermsVersionLabel, currentTermsVersionLabel } from "../../lib/legal-acceptance";
import { prisma } from "../../lib/prisma";

test("F-1079 label pins terms and privacy versions", () => {
  assert.equal(formatTermsVersionLabel({ terms: 3, privacy: 2 }), "terms v3, privacy v2");
  assert.equal(formatTermsVersionLabel({ terms: null, privacy: 2 }), "privacy v2");
  assert.equal(formatTermsVersionLabel({ terms: null, privacy: null }), null);
});

test("F-1079 Order has the columns and the live label resolves", async () => {
  const cols = await prisma.$queryRaw<{ column_name: string }[]>`SELECT column_name::text AS column_name FROM information_schema.columns WHERE table_name='Order' AND column_name IN ('termsVersion','termsAcceptedAt')`;
  assert.equal(cols.length, 2);
  const label = await currentTermsVersionLabel();
  assert.ok(label === null || /^terms v\d+/.test(label) || /^privacy v\d+/.test(label));
  await prisma.$disconnect();
});
