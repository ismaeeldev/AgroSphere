import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { checkStorageQuota } from "@/lib/storage-quota";
import { checkAndReserveAiCostBudget, releaseAiCostBudget } from "@/lib/ai/cost-budget";
import { callWithPolicy } from "@/lib/ai/resilience";
import { VENDOR_POLICIES } from "@/lib/ai/vendor-policies";
import { destroyAuthenticated, uploadAuthenticated } from "@/lib/cloudinary/signed-delivery";
import { createKindwiseClient } from "./kindwise";
import { checkDiagnosisRateLimit } from "./rate-limit";
import type { DiagnosisDeps } from "./service";

// Production wiring for runDiagnosis. Tests build their own DiagnosisDeps with fakes instead.
export function createProductionDiagnosisDeps(): DiagnosisDeps {
  return {
    kindwise: createKindwiseClient(),
    rateLimit: checkDiagnosisRateLimit,
    costBudget: checkAndReserveAiCostBudget,
    releaseBudget: releaseAiCostBudget,
    checkQuota: checkStorageQuota,
    // Cloudinary policy: 60s per attempt, 3 retries, own breaker. The SDK upload cannot be cancelled, so the policy
    // abandons a hung attempt; the stable public_id (idempotencyKey) makes a late/duplicate attempt overwrite, not duplicate.
    uploadImage: (buffer, folder, o) =>
      callWithPolicy(VENDOR_POLICIES.cloudinary, async () => {
        const r = await uploadAuthenticated(buffer, { folder, resourceType: "image", publicId: o?.idempotencyKey });
        return { url: r.url, bytes: r.bytes };
      }),
    addStorageBytes: async (tenantId, bytes) => {
      await prisma.tenant.update({ where: { id: tenantId }, data: { storageUsedBytes: { increment: bytes } } });
    },
    // destroyAuthenticated already swallows vendor errors (returns false); the policy adds a timeout + breaker only.
    destroyImage: (url) => callWithPolicy(VENDOR_POLICIES.cloudinary, () => destroyAuthenticated(url), { maxAttempts: 1 }),
    withTenant: withTenantContext,
  };
}
