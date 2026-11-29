import { NextRequest, NextResponse } from "next/server";
import { uploadBytesMatchDeclared } from "@/lib/upload-sniff";
import { auditImageUpload } from "@/lib/audit/write";
import { recordUploadedAsset } from "@/lib/storage-assets";
import { v2 as cloudinary } from "cloudinary";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { checkStorageQuota } from "@/lib/storage-quota";
import { checkUploadRateLimit, readUploadFormData } from "@/lib/cms/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB — a minimal, real cap, not a gold-plated upload pipeline
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

// Module 6.3 — a minimal, reusable server-side Cloudinary upload route for category images.
// Deliberately NOT over-engineered (no signed direct-to-Cloudinary upload widget, no image
// variants/transformations pipeline) — this exists so Module 6.4's product-image upload can
// extend/copy this exact pattern later, not to be a complete media-management system now. Gated
// by the SAME checkStorageQuota helper 6.4 will reuse, per the 6.3 spec's instruction.
async function handler(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["product_manager", "tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/categories"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;

  // Module 14 audit: same per-staff upload throttle as the agents / case-study / settings uploads (30 per 10 min), BEFORE any body is read.
  const limited = await checkUploadRateLimit(tenantId, guardCtx.session?.user.id ?? "unknown");
  if (limited) return limited as NextResponse;

  const formData = await readUploadFormData(req);
  if (formData instanceof Response) return formData as NextResponse;
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "invalid_input", message: "No file provided.", retryable: false },
      { status: 400 }
    );
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: "invalid_input", message: "Only PNG, JPEG, or WEBP images are allowed.", retryable: false },
      { status: 400 }
    );
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "file_too_large", message: "Image must be 5 MB or smaller.", retryable: false },
      { status: 400 }
    );
  }

  const withinQuota = await checkStorageQuota(tenantId, file.size);
  if (!withinQuota) {
    return NextResponse.json(
      {
        error: "storage_quota_exceeded",
        message: "This tenant's storage plan limit has been reached. Upgrade your plan or remove unused images.",
        retryable: false,
      },
      { status: 409 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!uploadBytesMatchDeclared(buffer, file.type)) {
    return NextResponse.json({ error: "invalid_input", message: "The file contents do not match an allowed image type.", retryable: false }, { status: 400 });
  }
  const uploadResult = await new Promise<{ secure_url: string; bytes: number }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: `agrosphere/${tenantId}/categories`, resource_type: "image" },
      (error, result) => {
        if (error || !result) return reject(error ?? new Error("Upload failed"));
        resolve({ secure_url: result.secure_url, bytes: result.bytes });
      }
    );
    stream.end(buffer);
  }).catch((err) => {
    console.error("Cloudinary upload failed:", err);
    return null;
  });

  if (!uploadResult) {
    return NextResponse.json(
      { error: "upload_failed", message: "Image upload failed. Please try again.", retryable: true },
      { status: 502 }
    );
  }

  // Increment storageUsedBytes atomically — happens only AFTER the upload actually succeeded, so
  // a failed upload never inflates the tenant's recorded usage.
  await recordUploadedAsset(tenantId, uploadResult.secure_url, uploadResult.bytes);
  await auditImageUpload(tenantId, (guardCtx.session?.user.id ?? "unknown"), "categories", uploadResult.bytes);

  return NextResponse.json({ url: uploadResult.secure_url });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
