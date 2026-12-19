// DEV-ONLY (audit B): bare Tenant rows in every lifecycle state for the illegal-transition probe.   create | purge | peek
//   npx tsx --env-file=.env.local scripts/audit/audit-b-lifecycle.mts create <out.json>
import { writeFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const mode = process.argv[2];
const P = "abl";
const STATES: Record<string, Record<string, unknown>> = {
  pend: { status: "pending", pendingSince: new Date() },
  act: { status: "active" },
  rej: { status: "rejected", rejectionReason: "audit" },
  susp: { status: "suspended", suspensionReason: "policy_violation", suspendedAt: new Date() },
  sbill: { status: "suspended", suspensionReason: "billing", suspendedAt: new Date() },
  canc: { status: "cancelled" },
  del: { status: "active", deletedAt: new Date(), deletionRecoveryExpiresAt: new Date(Date.now() + 20 * 864e5), subdomainRetired: true },
  delexp: { status: "active", deletedAt: new Date(Date.now() - 40 * 864e5), deletionRecoveryExpiresAt: new Date(Date.now() - 10 * 864e5), subdomainRetired: true },
  pdel: { status: "pending", pendingSince: new Date(), deletedAt: new Date(), deletionRecoveryExpiresAt: new Date(Date.now() + 20 * 864e5), subdomainRetired: true },
  purged: { status: "active", deletedAt: new Date(Date.now() - 40 * 864e5), deletionRecoveryExpiresAt: new Date(Date.now() - 10 * 864e5), hardDeletedAt: new Date(), subdomainRetired: true },
};
try {
  if (mode === "create") {
    const out: Record<string, string> = {};
    for (const [k, extra] of Object.entries(STATES)) {
      const sub = `${P}-${k}`;
      await prisma.tenant.deleteMany({ where: { subdomain: sub } });
      const t = await prisma.tenant.create({ data: { name: `Audit ${k}`, subdomain: sub, businessCategory: "Synthetic test data", plan: "standard", ownerName: "Audit Owner", ownerEmail: "delivered@resend.dev", ...extra } as never });
      out[k] = t.id;
    }
    writeFileSync(process.argv[3], JSON.stringify(out)); console.log("created", Object.keys(out).join(","));
  } else if (mode === "peek") {
    const rows = await prisma.tenant.findMany({ where: { subdomain: { startsWith: P + "-" } }, select: { subdomain: true, status: true, suspensionReason: true, deletedAt: true, hardDeletedAt: true, subdomainRetired: true, rejectionReason: true } });
    console.log(JSON.stringify(rows.map((r) => ({ s: r.subdomain, st: r.status, sr: r.suspensionReason, del: !!r.deletedAt, hard: !!r.hardDeletedAt, ret: r.subdomainRetired }))));
  } else if (mode === "purge") {
    const r = await prisma.tenant.deleteMany({ where: { subdomain: { startsWith: P + "-" } } });
    console.log("deleted", r.count, "leftover", await prisma.tenant.count({ where: { subdomain: { startsWith: P + "-" } } }));
  }
} finally { await prisma.$disconnect(); }
