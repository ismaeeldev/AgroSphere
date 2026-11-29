import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { getOrSetAnonymousId } from "@/lib/guest-identity";
import { resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getCachedTenant } from "@/lib/tenant-cache";
import { createProductionDiagnosisDeps } from "@/lib/diagnosis/deps";
import { runDiagnosis } from "@/lib/diagnosis/service";
import { runWithAiContext } from "@/lib/ai/byok/context";
import { isAiError, toApiErrorResponse } from "@/lib/ai/resilience";
import { DIAGNOSIS_MAX_BODY_BYTES, DIAGNOSIS_MESSAGES } from "@/lib/diagnosis/config";
import { BodyTooLargeError, readBodyCapped } from "@/lib/rag/read-body";
import { clientIp } from "@/lib/rate-limit/ip";
import { DEMO_DIAGNOSIS_MESSAGES, attachDemoScanResult, claimDemoScan, isDemoTenantSubdomain, releaseDemoScan } from "@/lib/diagnosis/demo-limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/diagnose - Module 11.3 (SRS 4.9). Thin HTTP shell around runDiagnosis (lib/diagnosis/service.ts):
// tenant from the request's own subdomain only, Business plan gate, identity = logged-in customer userId
// OR the canonical signed anonymousId (lib/guest-identity.ts - the same mechanism the cart uses).
export const maxDuration = 45; // SRS 5.9a.1 hard ceiling

const NO_STORE = { "Cache-Control": "private, no-store" };
const err = (status: number, error: string, message: string, headers: Record<string, string> = {}) =>
  NextResponse.json({ status: "error", error, message, retryable: status >= 500 }, { status, headers: { ...NO_STORE, ...headers } });

async function handler(req: NextRequest): Promise<NextResponse> {
  const resolved = await resolveCustomerApiTenant(req);
  if (!resolved) return err(404, "not_found", "This store is unavailable right now.");
  const tenant = await getCachedTenant(resolved.subdomain);
  if (!tenant || tenant.plan !== "business") {
    return err(403, "feature_unavailable", "This feature isn't available on this store.");
  }
  // F-2773: the store switched photo diagnosis off: not served (404, like an unknown route).
  if (tenant.diagnosisEnabled === false) return err(404, "not_found", "This feature is not available on this store.");

  // Reject an oversized body BEFORE buffering it (formData() reads everything into memory). One 5 MB photo plus
  // multipart overhead fits well under 6 MB; a missing/invalid Content-Length falls through to the per-file checks.
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > DIAGNOSIS_MAX_BODY_BYTES) return err(413, "file_too_large", DIAGNOSIS_MESSAGES.tooLarge);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return err(400, "invalid_input", DIAGNOSIS_MESSAGES.noImage);
  }

  // The Content-Length check above trusts the client; a chunked body has none. Read through a capped stream so a
  // multi-GB upload is cancelled at the cap instead of being buffered by formData().
  let form: FormData | null = null;
  try {
    const { bytes } = await readBodyCapped(req, DIAGNOSIS_MAX_BODY_BYTES);
    form = await new Response(bytes as BodyInit, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
  } catch (e) {
    if (e instanceof BodyTooLargeError) return err(413, "file_too_large", DIAGNOSIS_MESSAGES.tooLarge);
  }
  if (!form) return err(400, "invalid_input", "Please choose a photo to scan.");
  const files = [...form.getAll("image"), ...form.getAll("file"), ...form.getAll("images")].filter((v): v is File => v instanceof File);

  const customer = await getStorefrontCustomer(resolved.tenantId);
  // getOrSetAnonymousId needs a response to attach a new cookie to; we copy it onto the real response below.
  const cookieHolder = new NextResponse(null);
  const anonymousId = getOrSetAnonymousId(req, cookieHolder);

  // Demo store only: a signed-in customer and ONE scan each (atomic unique-row claim). Real stores skip this entirely.
  const demoUserId = isDemoTenantSubdomain(resolved.subdomain) ? (customer?.id ?? null) : null;
  if (isDemoTenantSubdomain(resolved.subdomain)) {
    if (!demoUserId) return err(401, "sign_in_required", DEMO_DIAGNOSIS_MESSAGES.signInRequired);
    if (!(await claimDemoScan(resolved.tenantId, demoUserId))) return err(403, "demo_scan_used", DEMO_DIAGNOSIS_MESSAGES.scanUsed);
  }

  let result: Awaited<ReturnType<typeof runDiagnosis>>;
  try {
    result = await runWithAiContext({ tenantId: resolved.tenantId }, () =>
      runDiagnosis(
        {
          tenantId: resolved.tenantId,
          identity: customer ? { userId: customer.id, anonymousId: null } : { userId: null, anonymousId },
          disclaimerAcknowledged: form.get("disclaimerAcknowledged") === "true",
          files,
          clientIp: clientIp(req.headers),
          requestId: (req.headers.get("idempotency-key") ?? "").slice(0, 100) || undefined,
        },
        createProductionDiagnosisDeps(),
      ),
    );
  } catch (e) {
    if (demoUserId) await releaseDemoScan(resolved.tenantId, demoUserId);
    console.error("[diagnose] unexpected failure", (e as Error).message);
    if (isAiError(e)) {
      // Typed AI failure that escaped the pipeline: keep the diagnosis error shape, take status/Retry-After from the taxonomy.
      const r = toApiErrorResponse(e);
      return err(r.status, r.body.error, r.body.message, r.headers);
    }
    return err(500, "internal_error", DIAGNOSIS_MESSAGES.vendorFailure);
  }

  if (demoUserId) {
    if (result.httpStatus === 200 && "requestId" in result.body) await attachDemoScanResult(resolved.tenantId, demoUserId, result.body.requestId);
    else await releaseDemoScan(resolved.tenantId, demoUserId);
  }
  const res = NextResponse.json(result.body, {
    status: result.httpStatus,
    headers: { ...NO_STORE, ...("headers" in result ? result.headers : {}) },
  });
  for (const c of cookieHolder.cookies.getAll()) res.cookies.set(c);
  return res;
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
