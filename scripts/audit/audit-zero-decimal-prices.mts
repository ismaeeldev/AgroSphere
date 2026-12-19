// F-2101: read-only audit of stored product prices with a fractional part in a zero-decimal currency (UGX, JPY, ...).
// Usage: npx tsx --env-file=.env.local scripts/audit/audit-zero-decimal-prices.mts
import { prisma } from "../../lib/prisma";
import { currencyExponent } from "../../lib/checkout/take-rate";
const rows = await prisma.$queryRaw<{ id: string; tenantId: string; currency: string; price: string }[]>`
  SELECT id, "tenantId", currency, price::text AS price FROM "Product" WHERE price <> trunc(price)`;
const bad = rows.filter((r) => { try { return currencyExponent(r.currency) === 0; } catch { return false; } });
console.log(`products with a fractional price: ${rows.length}; of those in a zero-decimal currency: ${bad.length}`);
for (const r of bad.slice(0, 50)) console.log(`${r.tenantId} ${r.id} ${r.currency} ${r.price}`);
await prisma.$disconnect();
process.exit(0);
