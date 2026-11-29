import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { DISEASE_CATEGORIES, UNKNOWN_CATEGORY } from "@/lib/diagnosis/categories";
import { DIAGNOSIS_RULES_PATH, diagnosisApiError, guardDiagnosisRoute } from "@/lib/diagnosis/dashboard";
import { PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD } from "@/lib/diagnosis/config";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

// /api/dashboard/ai/diagnosis-rules - Module 11.3 (SRS 3.12.2). One row per (Kindwise disease category, default
// role tag); an override is a SPECIFIC product or a category, both null = "Automatic (by role tag)". Nothing here
// can touch the confidence floor: the floor is decided by the diagnose service BEFORE any rule is read.
// 11 Kindwise categories + the catch-all "unknown" row (S17: unmapped categories resolve to the `unknown` role tag and can be overridden like any other).
const RULE_CATEGORIES = [...DISEASE_CATEGORIES, UNKNOWN_CATEGORY];
const NO_STORE = { "Cache-Control": "private, no-store" };

async function GETImpl(req: NextRequest) {
  const guard = await guardDiagnosisRoute(req, DIAGNOSIS_RULES_PATH);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const { rules, products, categories } = await withTenantContext(tenantId, async (tx) => {
    const [rules, products, categories] = await Promise.all([
      tx.diseaseProductMappingRule.findMany({
        where: { tenantId },
        select: {
          diseaseCategory: true,
          overrideProductId: true,
          overrideCategoryId: true,
          overrideProduct: { select: { name: true, isActive: true, archivedAt: true } },
          overrideCategory: { select: { name: true } },
        },
      }),
      tx.product.findMany({ where: { tenantId, isActive: true, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 500 }),
      tx.category.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    return { rules, products, categories };
  });
  const byCategory = new Map(rules.map((r) => [r.diseaseCategory, r]));
  const rows = RULE_CATEGORIES.map((c) => {
    const r = byCategory.get(c.id);
    const override = r?.overrideProductId
      ? {
          type: "product" as const,
          id: r.overrideProductId,
          name: r.overrideProduct?.name ?? "Removed product",
          unavailable: !r.overrideProduct || !r.overrideProduct.isActive || !!r.overrideProduct.archivedAt,
        }
      : r?.overrideCategoryId
        ? { type: "category" as const, id: r.overrideCategoryId, name: r.overrideCategory?.name ?? "Removed category", unavailable: false }
        : null;
    return { diseaseCategory: c.id, diseaseLabel: c.label, roleTag: c.roleTag, override };
  });
  return NextResponse.json(
    { rows, products, categories, thresholdPercent: Math.round(PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD * 100) },
    { headers: NO_STORE },
  );
}

// PUT { diseaseCategory, overrideProductId } | { diseaseCategory, overrideCategoryId }
async function putHandler(req: NextRequest) {
  const guard = await guardDiagnosisRoute(req, DIAGNOSIS_RULES_PATH);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return diagnosisApiError(400, "validation_error", "Invalid request.");
  const categoryId = typeof body.diseaseCategory === "string" ? body.diseaseCategory : "";
  const known = RULE_CATEGORIES.find((c) => c.id === categoryId);
  if (!known) return diagnosisApiError(400, "validation_error", "Unknown disease category.", { field: "diseaseCategory" });
  const productId = typeof body.overrideProductId === "string" && body.overrideProductId ? body.overrideProductId : null;
  const overrideCategoryId = typeof body.overrideCategoryId === "string" && body.overrideCategoryId ? body.overrideCategoryId : null;
  if ((productId ? 1 : 0) + (overrideCategoryId ? 1 : 0) !== 1) {
    return diagnosisApiError(400, "validation_error", "Choose exactly one product or category override.", { field: "override" });
  }

  const result = await withTenantContext(tenantId, async (tx) => {
    if (productId) {
      const p = await tx.product.findFirst({ where: { id: productId, tenantId, isActive: true, archivedAt: null }, select: { id: true } });
      if (!p) return { ok: false as const, message: "That product is not available. Pick an active product from your catalog." };
    }
    if (overrideCategoryId) {
      const c = await tx.category.findFirst({ where: { id: overrideCategoryId, tenantId }, select: { id: true } });
      if (!c) return { ok: false as const, message: "That category is not in your catalog." };
    }
    await tx.diseaseProductMappingRule.upsert({
      where: { tenantId_diseaseCategory_roleTag: { tenantId, diseaseCategory: known.id, roleTag: known.roleTag } },
      create: { tenantId, diseaseCategory: known.id, roleTag: known.roleTag, overrideProductId: productId, overrideCategoryId },
      update: { overrideProductId: productId, overrideCategoryId },
    });
    return { ok: true as const };
  });
  if (!result.ok) return diagnosisApiError(400, "validation_error", result.message, { field: "override" });
  await writeTenantAudit(tenantId, guard.actor, AUDIT_ACTIONS.DIAGNOSIS_RULE_CHANGED, { type: "DiseaseProductMappingRule", id: null }, { diseaseCategory: known.id, override: productId ? "product" : "category", overrideId: (productId ?? overrideCategoryId) as string });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

// DELETE ?diseaseCategory=... - Reset to Automatic: nulls BOTH override fields on that row.
async function deleteHandler(req: NextRequest) {
  const guard = await guardDiagnosisRoute(req, DIAGNOSIS_RULES_PATH);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const categoryId = req.nextUrl.searchParams.get("diseaseCategory") ?? "";
  if (!RULE_CATEGORIES.some((c) => c.id === categoryId)) return diagnosisApiError(400, "validation_error", "Unknown disease category.", { field: "diseaseCategory" });
  await withTenantContext(tenantId, (tx) =>
    tx.diseaseProductMappingRule.updateMany({ where: { tenantId, diseaseCategory: categoryId }, data: { overrideProductId: null, overrideCategoryId: null } }),
  );
  await writeTenantAudit(tenantId, guard.actor, AUDIT_ACTIONS.DIAGNOSIS_RULE_CHANGED, { type: "DiseaseProductMappingRule", id: null }, { diseaseCategory: categoryId, override: "reset" });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, putHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));

export const GET = withErrorHandling(GETImpl);
