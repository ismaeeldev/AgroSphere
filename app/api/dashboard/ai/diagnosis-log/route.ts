import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { signedDeliveryUrl } from "@/lib/cloudinary/signed-delivery";
import { DIAGNOSIS_LOG_PATH, buildLogWhere, guardDiagnosisRoute, parseLogFilters, type DiagnosisLogRowDTO } from "@/lib/diagnosis/dashboard";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/ai/diagnosis-log - Module 11.3 (SRS 3.12.1). Tenant from the guarded session only; every
// read is tenant-scoped AND under RLS. Thumbnails are minted here as short-lived SIGNED URLs, only after the
// guard passed and only for rows of this tenant - the stored authenticated URL is never returned.
async function GETImpl(req: NextRequest) {
  const guard = await guardDiagnosisRoute(req, DIAGNOSIS_LOG_PATH);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const f = parseLogFilters(req.nextUrl.searchParams, await getTenantTimezone(tenantId));
  const where = buildLogWhere(tenantId, f);

  const { rows, total, diseases, page } = await withTenantContext(tenantId, async (tx) => {
    // Count first so an out-of-range ?page= clamps to the last page (same contract as every other dashboard list).
    const total = await tx.diagnosisRequest.count({ where });
    const page = Math.min(f.page, Math.max(1, Math.ceil(total / f.pageSize)));
    const [rows, diseases] = await Promise.all([
      tx.diagnosisRequest.findMany({
        where,
        orderBy: f.sort === "disease" ? [{ detectedDisease: f.dir }, { createdAt: "desc" }, { id: "desc" }] : [{ createdAt: f.dir }, { id: f.dir }],
        skip: (page - 1) * f.pageSize,
        take: f.pageSize,
        select: {
          id: true,
          imageUrl: true,
          createdAt: true,
          status: true,
          detectedDisease: true,
          confidence: true,
          belowConfidenceThreshold: true,
          recommendedProductIds: true,
          resultingOrderId: true,
        },
      }),
      tx.diagnosisRequest.findMany({
        where: { tenantId, detectedDisease: { not: null } },
        distinct: ["detectedDisease"],
        select: { detectedDisease: true },
        orderBy: { detectedDisease: "asc" },
        take: 200,
      }),
    ]);
    return { rows, total, diseases, page };
  });

  const ids = [...new Set(rows.flatMap((r) => r.recommendedProductIds))];
  const products = ids.length
    ? await withTenantContext(tenantId, (tx) => tx.product.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, name: true } }))
    : [];
  const nameById = new Map(products.map((p) => [p.id, p.name]));

  const dto: DiagnosisLogRowDTO[] = rows.map((r) => {
    let thumbnailUrl: string | null = null;
    try {
      thumbnailUrl = r.imageUrl ? signedDeliveryUrl(r.imageUrl, { expiresInSeconds: 600 }) : null;
    } catch {
      thumbnailUrl = null;
    }
    return {
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      thumbnailUrl,
      disease: r.detectedDisease,
      status: r.status,
      confidencePercent: r.confidence == null ? null : Math.round(Number(r.confidence) * 100),
      belowThreshold: r.belowConfidenceThreshold,
      products: r.recommendedProductIds.map((id) => ({ id, name: nameById.get(id) ?? "Removed product" })),
      ledToOrder: r.resultingOrderId != null,
      resultingOrderId: r.resultingOrderId,
    };
  });

  return NextResponse.json(
    {
      rows: dto,
      total,
      page,
      pageSize: f.pageSize,
      pageCount: Math.max(1, Math.ceil(total / f.pageSize)),
      diseaseOptions: diseases.map((d) => d.detectedDisease).filter((d): d is string => !!d),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export const GET = withErrorHandling(GETImpl);
