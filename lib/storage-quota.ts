import type { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Module 6.3 (Category Management) builds this helper FIRST, ahead of Module 6.4 (Product
// Management) in build order, because 6.3's own image upload needs the same storage-quota gate
// 6.4 will need for product images — per the 6.3 spec's explicit instruction to build ONE shared
// `checkStorageQuota(tenantId, incomingBytes)` helper now and have both sub-modules call it,
// rather than each sub-module rolling its own enforcement. `Tenant.storageUsedBytes` already
// exists on the schema (Module 2's commerce schema), so no migration is needed for this helper.
//
// Per-plan storage caps are NOT yet specified anywhere in the SRS/master-guide docs read so far
// (that table is expected to land with Module 6.4 or Module 5.3's plan-tier definitions) — these
// are a deliberately conservative placeholder, generous enough not to block ordinary category/
// product image usage during this module's own build and testing, but still a REAL enforced cap,
// not a no-op stub. Module 6.4 (or whichever module formally specifies plan storage limits) should
// replace this table with the authoritative numbers rather than treating its mere existence as
// settled policy.
// Exported (Module 6.4) so a lightweight "/api/dashboard/account/storage-usage" read-only route
// can report {usedBytes, capBytes} back to the product/category form's client-side pre-check
// without duplicating this table — the enforcement itself still only ever happens inside
// checkStorageQuota below, this export is read-only reporting.
export const PLAN_STORAGE_CAP_BYTES: Record<PlanTier, number> = {
  startup: 500 * 1024 * 1024, // 500 MB
  standard: 2 * 1024 * 1024 * 1024, // 2 GB
  business: 10 * 1024 * 1024 * 1024, // 10 GB
};

export interface StorageQuotaStatus {
  allowed: boolean;
  usedBytes: number;
  capBytes: number;
}

/**
 * Detailed form of the same check (Module 9.2): used/cap figures alongside the verdict, for
 * callers that want to show numbers. checkStorageQuota below is a thin wrapper over THIS function,
 * so there is exactly one implementation of the comparison.
 */
export async function getStorageQuotaStatus(tenantId: string, incomingBytes: number): Promise<StorageQuotaStatus> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { storageUsedBytes: true, plan: true },
  });
  if (!tenant) return { allowed: false, usedBytes: 0, capBytes: 0 };
  const capBytes = PLAN_STORAGE_CAP_BYTES[tenant.plan];
  const usedBytes = Number(tenant.storageUsedBytes);
  return { allowed: usedBytes + incomingBytes <= capBytes, usedBytes, capBytes };
}

/**
 * Returns true if `incomingBytes` more usage would still fit under this tenant plan storage
 * cap, false if it would exceed it. Does NOT itself increment Tenant.storageUsedBytes: the
 * caller increments it (atomically, after a successful upload); this is a pre-flight check only.
 * The single shared helper for every upload route (products, categories, agents, case studies).
 */
export async function checkStorageQuota(tenantId: string, incomingBytes: number): Promise<boolean> {
  return (await getStorageQuotaStatus(tenantId, incomingBytes)).allowed;
}
