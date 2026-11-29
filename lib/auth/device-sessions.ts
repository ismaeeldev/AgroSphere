import { withTenantContext } from "@/lib/auth-db";

// F-433: the signed-in user's own live sessions (browser, masked IP, last seen). Never returns the session token.
export interface DeviceSessionRow {
  id: string;
  deviceLabel: string;
  ipMasked: string | null;
  lastSeenAt: Date | null;
  createdAt: Date | null;
  current: boolean;
}

export async function listDeviceSessions(tenantId: string, userId: string, currentHash: string | null, now: Date = new Date()): Promise<DeviceSessionRow[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.session.findMany({
      where: { userId, isImpersonation: false, expires: { gt: now } },
      orderBy: [{ lastSeenAt: { sort: "desc", nulls: "last" } }, { expires: "desc" }],
      take: 25,
      select: { id: true, sessionToken: true, deviceLabel: true, ipMasked: true, lastSeenAt: true, createdAt: true },
    })
  );
  return rows.map((r) => ({ id: r.id, deviceLabel: r.deviceLabel ?? "Unknown device", ipMasked: r.ipMasked, lastSeenAt: r.lastSeenAt, createdAt: r.createdAt, current: !!currentHash && r.sessionToken === currentHash }));
}
