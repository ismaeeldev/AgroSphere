// AI BYOK live test, step 3 of 3: purge the throwaway tenants named in the manifest (refuses anything flagged isDemo).
//   npx tsx --env-file=.env.local scripts/ai-rag/ai-byok-live-purge.mts
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { purgeTenant } from "../../tests/helpers/r12i.mts";

const m = JSON.parse(readFileSync(join(tmpdir(), "ai-byok-live.json"), "utf8")) as { business: { id: string }; startup: { id: string } };
const { prisma } = await import("../../lib/prisma");
for (const id of [m.business.id, m.startup.id]) {
  const t = await prisma.tenant.findUnique({ where: { id }, select: { isDemo: true, subdomain: true } });
  if (!t) continue;
  if (t.isDemo) throw new Error("refusing to purge a demo tenant");
  if (!/^aib[ks]/.test(t.subdomain)) throw new Error("refusing: not a live-test tenant");
  await purgeTenant(id);
  await prisma.tenant.deleteMany({ where: { id } }).catch(() => 0);
  console.log("purged", t.subdomain);
}
await prisma.$disconnect();
