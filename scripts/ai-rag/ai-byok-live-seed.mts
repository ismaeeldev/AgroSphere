// AI BYOK live test, step 1 of 3: seed THROWAWAY tenants (never the demo). Writes a JSON manifest (no secrets besides the fixed throwaway
// password) to the OS temp dir. Purge with scripts/ai-rag/ai-byok-live-purge.mts.
//   npx tsx --env-file=.env.local scripts/ai-rag/ai-byok-live-seed.mts
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import bcrypt from "bcryptjs";
import { createTenant } from "../../tests/helpers/r12i.mts";

if (process.env.NODE_ENV === "production" && process.env.ALLOW_LIVE_SEED !== "1") console.warn("note: seeding throwaway tenants against the configured database");
const { withTenantContext } = await import("../../lib/auth-db");
const stamp = Date.now().toString(36).slice(-5);
const PASSWORD = "AiByok-Live-2026!";
const hash = await bcrypt.hash(PASSWORD, 10);

async function user(tenantId: string, email: string, name: string, roles: string[]) {
  await withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: roles as never, name, email, passwordHash: hash, emailVerified: new Date() } }));
}
const biz = `aibk${stamp}`;
const startup = `aibs${stamp}`;
const bizId = await createTenant(biz, "business", "AI BYOK live test (business)");
const startupId = await createTenant(startup, "startup", "AI BYOK live test (startup)");
await user(bizId, `owner@${biz}.example.test`, "Live Owner", ["tenant_owner"]);
await user(bizId, `admin@${biz}.example.test`, "Live Admin", ["tenant_admin"]);
await user(bizId, `finance@${biz}.example.test`, "Live Finance", ["finance_manager"]);
await user(startupId, `owner@${startup}.example.test`, "Startup Owner", ["tenant_owner"]);
const { prisma } = await import("../../lib/prisma");
await prisma.tenant.update({ where: { id: bizId }, data: { chatbotEnabled: true } });
const manifest = { password: PASSWORD, root: process.env.LIVE_ROOT ?? "localhost:3300", business: { id: bizId, sub: biz, owner: `owner@${biz}.example.test`, admin: `admin@${biz}.example.test`, finance: `finance@${biz}.example.test` }, startup: { id: startupId, sub: startup, owner: `owner@${startup}.example.test` } };
const file = join(tmpdir(), "ai-byok-live.json");
writeFileSync(file, JSON.stringify(manifest, null, 2), { mode: 0o600 });
console.log(`seeded throwaway tenants ${biz} (business) and ${startup} (startup). Manifest: ${file}`);
await prisma.$disconnect();
