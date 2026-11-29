// Module 14.3 - Incident log + observability reads (platform-context RLS policy only; no RLS-bypassing role).
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { SEVERITIES, type Severity } from "./severity";

export const INCIDENT_STATUSES = ["open", "monitoring", "resolved"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export interface Actor {
  id: string;
  name: string;
}

/** At most one unresolved synthetic incident per check (partial unique index); a repeat returns the existing one. */
export async function openSyntheticIncident(checkType: string, severity: Severity, title: string, summary: string) {
  const attempt = () =>
    withPlatformContext(async (tx) => {
      const existing = await tx.incident.findFirst({ where: { source: "synthetic", checkType, status: { not: "resolved" } } });
      if (existing) return existing;
      return tx.incident.create({ data: { severity, title, summary: summary.slice(0, 500), source: "synthetic", checkType } });
    });
  try {
    return await attempt();
  } catch (err) {
    // Two overlapping alert paths raced past findFirst; the partial unique index rejected the loser. Its transaction is
    // aborted, so re-read in a fresh one and return the winner instead of failing the alert.
    if ((err as { code?: string }).code === "P2002") return attempt();
    throw err;
  }
}

export async function resolveSyntheticIncident(checkType: string): Promise<number> {
  return withPlatformContext(async (tx) => {
    const r = await tx.incident.updateMany({
      where: { source: "synthetic", checkType, status: { not: "resolved" } },
      data: { status: "resolved", resolvedAt: new Date() },
    });
    return r.count;
  });
}

export function validatePostmortemUrl(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string" || v.length > 500) throw new RangeError("invalid_postmortem_url");
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new RangeError("invalid_postmortem_url");
  }
  if (u.protocol !== "https:") throw new RangeError("invalid_postmortem_url");
  return u.toString();
}

export async function createIncident(input: { severity: string; title: string; summary?: string }, actor: Actor) {
  if (!SEVERITIES.includes(input.severity as Severity)) throw new RangeError("invalid_severity");
  const title = (input.title ?? "").trim();
  if (!title || title.length > 200) throw new RangeError("invalid_title");
  return withPlatformContext(async (tx) => {
    const row = await tx.incident.create({
      data: { severity: input.severity, title, summary: input.summary?.trim().slice(0, 1000) || null, createdById: actor.id, createdByName: actor.name },
    });
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.INCIDENT_OPENED, targetType: "Incident", targetId: row.id, metadata: { severity: row.severity } },
    });
    return row;
  });
}

export async function updateIncident(id: string, patch: { status?: unknown; postmortemUrl?: unknown }, actor: Actor) {
  const data: Record<string, unknown> = {};
  if (patch.status !== undefined) {
    if (!INCIDENT_STATUSES.includes(patch.status as IncidentStatus)) throw new RangeError("invalid_status");
    data.status = patch.status;
    data.resolvedAt = patch.status === "resolved" ? new Date() : null;
  }
  const pm = validatePostmortemUrl(patch.postmortemUrl);
  if (pm !== undefined) data.postmortemUrl = pm;
  return withPlatformContext(async (tx) => {
    const cur = await tx.incident.findUnique({ where: { id } });
    if (!cur) return null;
    const row = await tx.incident.update({ where: { id }, data });
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.INCIDENT_UPDATED, targetType: "Incident", targetId: id, metadata: { status: row.status } },
    });
    return row;
  });
}

/**
 * SRS 5.11.3: email the owners of every ACTIVE tenant about a SEV-1/SEV-2 incident, once (tenantsNotifiedAt guards a
 * double send). Uses sendTenantIncidentNotice; audit-logged as incident_tenants_notified.
 */
export async function notifyTenantsOfIncident(
  id: string,
  actor: Actor,
  deps: { send?: (to: string[], s: string, h: string) => Promise<void> } = {},
): Promise<{ result: "not_found" | "not_eligible" | "already_notified" } | { result: "sent"; recipients: number }> {
  const picked = await withPlatformContext(async (tx) => {
    const inc = await tx.incident.findUnique({ where: { id } });
    if (!inc) return { result: "not_found" as const };
    if (!["sev1", "sev2"].includes(inc.severity) || inc.status === "resolved") return { result: "not_eligible" as const };
    if (inc.tenantsNotifiedAt) return { result: "already_notified" as const };
    // Claim first (atomic): a concurrent second click matches 0 rows.
    const claimed = await tx.incident.updateMany({ where: { id, tenantsNotifiedAt: null }, data: { tenantsNotifiedAt: new Date() } });
    if (claimed.count !== 1) return { result: "already_notified" as const };
    // The platform RLS context cannot read tenant-scoped User rows (it only sees tenantId IS NULL users), so a User query here
    // always returned nobody. Tenant.ownerEmail is the platform-readable owner address (same source the billing notices use).
    const owners = await tx.tenant.findMany({
      where: { status: "active", isDemo: false, deletedAt: null, ownerEmail: { not: null } },
      select: { ownerEmail: true },
    });
    return { result: "ok" as const, inc, to: [...new Set(owners.map((o) => o.ownerEmail as string))] };
  });
  if (picked.result !== "ok") return { result: picked.result };
  try {
    if (picked.to.length > 0) {
      const { sendTenantIncidentNotice } = await import("./notify");
      await sendTenantIncidentNotice(picked.to, { severity: picked.inc.severity, title: picked.inc.title, summary: picked.inc.summary }, deps.send);
    }
  } catch (e) {
    // Release the claim so the operator can retry after a vendor failure.
    await withPlatformContext((tx) => tx.incident.updateMany({ where: { id }, data: { tenantsNotifiedAt: null } }));
    throw e;
  }
  await withPlatformContext((tx) =>
    tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.INCIDENT_TENANTS_NOTIFIED, targetType: "Incident", targetId: id, metadata: { recipients: picked.to.length, severity: picked.inc.severity } },
    }),
  );
  return { result: "sent", recipients: picked.to.length };
}

export async function markCostAnomalyReviewed(id: string, actor: Actor): Promise<boolean> {
  return withPlatformContext(async (tx) => {
    const r = await tx.aiSpendDaily.updateMany({ where: { id, alertedAt: { not: null }, reviewedAt: null }, data: { reviewedAt: new Date(), reviewedById: actor.id } });
    if (r.count === 1) {
      await tx.auditLog.create({
        data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.COST_ANOMALY_REVIEWED, targetType: "AiSpendDaily", targetId: id, metadata: {} },
      });
    }
    return r.count === 1;
  });
}

export async function loadObservability() {
  return withPlatformContext(async (tx) => {
    const [checks, alerts, incidents] = await Promise.all([
      tx.syntheticCheckStatus.findMany({ orderBy: { checkType: "asc" } }),
      tx.aiSpendDaily.findMany({ where: { alertedAt: { not: null } }, orderBy: { alertedAt: "desc" }, take: 25 }),
      tx.incident.findMany({ where: { severity: { in: ["sev1", "sev2"] } }, orderBy: { startedAt: "desc" }, take: 25 }),
    ]);
    const ids = [...new Set(alerts.map((a) => a.tenantId))];
    const tenants = ids.length ? await tx.tenant.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const names = new Map(tenants.map((t) => [t.id, t.name]));
    return {
      checks: checks.map((c) => ({
        checkType: c.checkType,
        lastResult: c.lastResult,
        consecutiveFails: c.consecutiveFails,
        lastCheckedAt: c.lastCheckedAt?.toISOString() ?? null,
        lastLatencyMs: c.lastLatencyMs,
        lastDetail: c.lastDetail,
      })),
      alerts: alerts.map((a) => ({
        id: a.id,
        tenantId: a.tenantId,
        tenantName: names.get(a.tenantId) ?? a.tenantId,
        vendor: a.vendor,
        day: a.day.toISOString().slice(0, 10),
        amount: Number(a.amount),
        baseline: a.alertBaseline === null ? null : Number(a.alertBaseline),
        reviewed: !!a.reviewedAt,
      })),
      incidents: incidents.map((i) => ({
        id: i.id,
        severity: i.severity,
        status: i.status,
        title: i.title,
        startedAt: i.startedAt.toISOString(),
        resolvedAt: i.resolvedAt?.toISOString() ?? null,
        postmortemUrl: i.postmortemUrl,
        tenantsNotified: !!i.tenantsNotifiedAt,
      })),
    };
  });
}
export type ObservabilityData = Awaited<ReturnType<typeof loadObservability>>;
