// Diagnosis admission under BYOK (R-25). Own Kindwise key: no platform limit. Trial: lifetime diagnosis pool per tenant, taken with ONE
// atomic SQL statement (cannot overshoot under concurrency) and given back if no paid call succeeded. Demo, flag off and the
// legacy/transition cap keep the existing reservation untouched.
import { aiCtx, AiKeyRefusedError, getProviderKey } from "./context";
import { byokEnforced } from "@/lib/ai/keys";
import { getTrialSettings } from "./trial-settings";
import { getKindwiseRemaining, type PoolReading } from "./kindwise-pool";

let kindwiseReader: ((key: string) => Promise<PoolReading | null>) | null = null;
/** Test seam only. */
export function __setKindwiseReader(f: typeof kindwiseReader): void {
  kindwiseReader = f;
}

export async function diagnosisReserve(tenantId: string, legacy: () => Promise<{ allowed: boolean }>): Promise<{ allowed: boolean }> {
  const ctx = aiCtx();
  if (!ctx || ctx.tenantId !== tenantId || !byokEnforced()) return legacy();
  let source: string;
  try {
    source = (await getProviderKey("kindwise")).source;
  } catch (e) {
    if (e instanceof AiKeyRefusedError) return { allowed: false };
    throw e;
  }
  if (source === "demo" || source === "platform_legacy") return legacy();
  if (source === "tenant") return { allowed: true };
  const t = await getTrialSettings();
  if (t.killSwitch) return { allowed: false };
  // Real remaining credits of the shared platform key: below the reserve (or unverifiable) the trial stops, failing CLOSED.
  const platform = await getProviderKey("kindwise").catch(() => null);
  const reading = platform ? await (kindwiseReader ?? getKindwiseRemaining)(platform.key) : null;
  if (!reading || reading.remaining < t.kindwiseReserve) return { allowed: false };
  const { withTenantContext } = await import("@/lib/auth-db");
  const n = await withTenantContext(tenantId, (tx) =>
    tx.$executeRaw`INSERT INTO "TenantAiTrialUsage" ("tenantId","diagnosesUsed","updatedAt") SELECT ${tenantId}, 1, now() WHERE ${t.lifetimeDiagnoses}::int >= 1
      ON CONFLICT ("tenantId") DO UPDATE SET "diagnosesUsed" = "TenantAiTrialUsage"."diagnosesUsed" + 1, "updatedAt" = now()
      WHERE "TenantAiTrialUsage"."diagnosesUsed" < ${t.lifetimeDiagnoses}::int`,
  );
  return { allowed: n === 1 };
}

export async function diagnosisRelease(tenantId: string, legacy: () => Promise<void>): Promise<void> {
  const ctx = aiCtx();
  if (!ctx || ctx.tenantId !== tenantId || !byokEnforced()) return legacy();
  const r = ctx.resolved.get("kindwise");
  const res = r ? await r.catch(() => null) : null;
  if (!res || !res.ok) return;
  if (res.source !== "trial") return res.source === "tenant" ? undefined : legacy();
  const { withTenantContext } = await import("@/lib/auth-db");
  await withTenantContext(tenantId, (tx) => tx.$executeRaw`UPDATE "TenantAiTrialUsage" SET "diagnosesUsed" = GREATEST(0, "diagnosesUsed" - 1) WHERE "tenantId" = ${tenantId}`);
}
