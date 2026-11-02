import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { parseBundleInput } from "@/lib/bundles/shared";
import { deleteBundle, replaceConstituent, retireBundle, setBundleActive, updateBundle } from "@/lib/bundles/server";
import { bundleApiError, guardBundlesRoute, ruleErrorResponse } from "@/lib/bundles/route-guard";

type Ctx = { params: Promise<{ id: string }> };

// PATCH body: { action: "update", ...BundleInput } | { action: "replace", oldProductId, newProductId }
//           | { action: "retire" } | { action: "activate" } | { action: "deactivate" }
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await (args[0] as Ctx).params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return bundleApiError(400, "validation_error", "Invalid request.");
  try {
    switch (body.action) {
      case "update": {
        const parsed = parseBundleInput(body);
        if (!parsed.ok) return bundleApiError(400, "validation_error", parsed.message, { field: parsed.field });
        await updateBundle(guard.tenantId, id, parsed.data);
        return NextResponse.json({ ok: true });
      }
      case "replace": {
        if (typeof body.oldProductId !== "string" || typeof body.newProductId !== "string") {
          return bundleApiError(400, "validation_error", "Choose the product to replace and its replacement.");
        }
        return NextResponse.json({ ok: true, ...(await replaceConstituent(guard.tenantId, id, body.oldProductId, body.newProductId)) });
      }
      case "retire":
        await retireBundle(guard.tenantId, id);
        return NextResponse.json({ ok: true });
      case "activate":
      case "deactivate":
        await setBundleActive(guard.tenantId, id, body.action === "activate");
        return NextResponse.json({ ok: true });
      default:
        return bundleApiError(400, "validation_error", "Unknown action.");
    }
  } catch (err) {
    const res = ruleErrorResponse(err);
    if (res) return res;
    throw err;
  }
}

async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await (args[0] as Ctx).params;
  try {
    const r = await deleteBundle(guard.tenantId, id);
    return NextResponse.json({
      deleted: r.kind === "deleted",
      deactivated: r.kind === "deactivated",
      message: r.kind === "deleted" ? "Bundle deleted." : "This bundle has order history, so it was deactivated instead of deleted.",
    });
  } catch (err) {
    const res = ruleErrorResponse(err);
    if (res) return res;
    throw err;
  }
}

export const PATCH = withCsrfCheck(null, patchHandler);
export const DELETE = withCsrfCheck(null, deleteHandler);
