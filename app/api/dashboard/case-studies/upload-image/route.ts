import { NextRequest, NextResponse } from "next/server";
import { uploadBytesMatchDeclared } from "@/lib/upload-sniff";
import { auditImageUpload } from "@/lib/audit/write";
import { recordUploadedAsset } from "@/lib/storage-assets";
import { v2 as cloudinary } from "cloudinary";
import { withCsrfCheck } from "@/lib/csrf";
import { checkStorageQuota } from "@/lib/storage-quota";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { checkUploadRateLimit, readUploadFormData } from "@/lib/cms/route-guard";
import { caseStudyApiError, guardCaseStudiesRoute } from "@/lib/case-studies/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

// Before / after / farmer-avatar upload. Same shape as the products and agents upload routes: the
// storage-quota gate (the ONE shared checkStorageQuota in lib/storage-quota.ts) runs BEFORE the
// file is sent to Cloudinary; storageUsedBytes is incremented only after a successful upload.
async function handler(req: NextRequest) {
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const limited = await checkUploadRateLimit(tenantId, actor.id);
  if (limited) return limited as NextResponse;

  const formData = await readUploadFormData(req);
  if (formData instanceof Response) return formData as NextResponse;
  const file = formData.get("file");
  if (!(file instanceof File)) return caseStudyApiError(400, "invalid_input", "No file provided.");
  if (!ALLOWED_TYPES.has(file.type)) return caseStudyApiError(400, "invalid_input", "Only PNG, JPEG, or WEBP images are allowed.");
  if (file.size > MAX_UPLOAD_BYTES) return caseStudyApiError(400, "file_too_large", "Image must be 5 MB or smaller.");

  if (!(await checkStorageQuota(tenantId, file.size))) {
    return caseStudyApiError(409, "storage_quota_exceeded", "This tenant's storage plan limit has been reached. Upgrade your plan or remove unused images.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!uploadBytesMatchDeclared(buffer, file.type)) {
    return NextResponse.json({ error: "invalid_input", message: "The file contents do not match an allowed image type.", retryable: false }, { status: 400 });
  }
  const uploadResult = await new Promise<{ secure_url: string; bytes: number }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ folder: `agrosphere/${tenantId}/case-studies`, resource_type: "image" }, (error, result) => {
      if (error || !result) return reject(error ?? new Error("Upload failed"));
      resolve({ secure_url: result.secure_url, bytes: result.bytes });
    });
    stream.end(buffer);
  }).catch((err) => {
    console.error("Cloudinary upload failed:", err);
    return null;
  });

  if (!uploadResult) {
    return NextResponse.json({ error: "upload_failed", message: "Upload failed — try again.", retryable: true }, { status: 502 });
  }

  await recordUploadedAsset(tenantId, uploadResult.secure_url, uploadResult.bytes);
  await auditImageUpload(tenantId, actor.id, "case-studies", uploadResult.bytes);
  return NextResponse.json({ url: uploadResult.secure_url });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
