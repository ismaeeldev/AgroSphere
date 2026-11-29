import type { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getFeatureFlag } from "@/lib/billing/feature-flags";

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
  // SRS 2.3.1a: 2 GB / 10 GB / 50 GB (the seeded `storage-gb` FeatureFlag rows say the same; this table is only the no-flag fallback).
  startup: 2 * 1024 * 1024 * 1024,
  standard: 10 * 1024 * 1024 * 1024,
  business: 50 * 1024 * 1024 * 1024,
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
  // Module 13.1: the editable Feature Gating Matrix (storage-gb) is the source of truth; the table above is only the fallback when
  // no flag row exists. A blank (null) limit = unlimited. Lowering a cap only blocks NEW uploads, never touches stored data.
  const flag = await getFeatureFlag(tenant.plan, "storage-gb");
  const capBytes = flag ? (flag.numericLimit === null ? Number.MAX_SAFE_INTEGER : flag.numericLimit * 1024 ** 3) : PLAN_STORAGE_CAP_BYTES[tenant.plan];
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

/** The tenant's storage cap in bytes (feature-matrix `storage-gb`, plan table fallback, null limit = unlimited). Same rule as getStorageQuotaStatus. */
export async function resolveStorageCapBytes(tenantId: string): Promise<number | null> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
  if (!tenant) return null;
  const flag = await getFeatureFlag(tenant.plan, "storage-gb");
  return flag ? (flag.numericLimit === null ? Number.MAX_SAFE_INTEGER : flag.numericLimit * 1024 ** 3) : PLAN_STORAGE_CAP_BYTES[tenant.plan];
}
