import { withTenantContext } from "@/lib/auth-db";
import { isDemoTenantCached } from "@/lib/demo/email-policy";
import { prisma } from "@/lib/prisma";
import { checkStorageQuota } from "@/lib/storage-quota";
import { checkAndReserveAiCostBudget, releaseAiCostBudget } from "@/lib/ai/cost-budget";
import { diagnosisRelease, diagnosisReserve } from "@/lib/ai/byok/diagnosis-gate";
import { callWithPolicy } from "@/lib/ai/resilience";
import { VENDOR_POLICIES } from "@/lib/ai/vendor-policies";
import { destroyAuthenticated, uploadAuthenticated } from "@/lib/cloudinary/signed-delivery";
import { DIAGNOSIS_VENDOR_BUDGET } from "./config";
import { createKindwiseClient } from "./kindwise";
import { releaseMonthlyDiagnosis, reserveMonthlyDiagnosis } from "./monthly-cap";
import { checkDiagnosisIpRateLimit, checkDiagnosisRateLimit } from "./rate-limit";
import type { DiagnosisDeps } from "./service";

// Production wiring for runDiagnosis. Tests build their own DiagnosisDeps with fakes instead.
export function createProductionDiagnosisDeps(): DiagnosisDeps {
  return {
    kindwise: createKindwiseClient({ timeoutMs: DIAGNOSIS_VENDOR_BUDGET.kindwise.timeoutMs, policyExtra: { maxAttempts: DIAGNOSIS_VENDOR_BUDGET.kindwise.maxAttempts } }),
    rateLimit: checkDiagnosisRateLimit,
    ipRateLimit: checkDiagnosisIpRateLimit,
    // BYOK: own key = no platform limit, trial = lifetime pool; legacy cap otherwise (lib/ai/byok/diagnosis-gate.ts).
    costBudget: (tenantId, vendor, cost) => diagnosisReserve(tenantId, () => checkAndReserveAiCostBudget(tenantId, vendor, cost)),
    isDemoTenant: (tenantId: string) => isDemoTenantCached(tenantId, async (id) => (await prisma.tenant.findUnique({ where: { id }, select: { isDemo: true } }))?.isDemo === true),
    releaseBudget: (tenantId, vendor, cost) => diagnosisRelease(tenantId, () => releaseAiCostBudget(tenantId, vendor, cost)),
    monthlyCap: { reserve: (tenantId) => reserveMonthlyDiagnosis(tenantId), release: (key) => releaseMonthlyDiagnosis(key) },
    checkQuota: checkStorageQuota,
    // Cloudinary policy (own breaker) bounded to the diagnosis time budget (see DIAGNOSIS_VENDOR_BUDGET). The SDK upload
    // cannot be cancelled, so the policy abandons a hung attempt; the stable public_id (idempotencyKey) makes a
    // late/duplicate attempt overwrite, not duplicate.
    uploadImage: (buffer, folder, o) =>
      callWithPolicy(
        { ...VENDOR_POLICIES.cloudinary, timeoutMs: DIAGNOSIS_VENDOR_BUDGET.upload.timeoutMs },
        async () => {
          const r = await uploadAuthenticated(buffer, { folder, resourceType: "image", publicId: o?.idempotencyKey });
          return { url: r.url, bytes: r.bytes };
        },
        { maxAttempts: DIAGNOSIS_VENDOR_BUDGET.upload.maxAttempts },
      ),
    addStorageBytes: async (tenantId, bytes) => {
      await prisma.tenant.update({ where: { id: tenantId }, data: { storageUsedBytes: { increment: bytes } } });
    },
    // destroyAuthenticated already swallows vendor errors (returns false); the policy adds a timeout + breaker only.
    destroyImage: (url) => callWithPolicy(VENDOR_POLICIES.cloudinary, () => destroyAuthenticated(url), { maxAttempts: 1 }),
    withTenant: withTenantContext,
  };
}
