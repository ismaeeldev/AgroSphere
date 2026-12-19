import { NextRequest, NextResponse } from "next/server";
import { uploadBytesMatchDeclared } from "@/lib/upload-sniff";
import { auditImageUpload } from "@/lib/audit/write";
import { recordUploadedAsset } from "@/lib/storage-assets";
import { v2 as cloudinary } from "cloudinary";
import { withCsrfCheck } from "@/lib/csrf";
import { checkStorageQuota } from "@/lib/storage-quota";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { checkUploadRateLimit, cmsApiError, guardCmsRoute, readUploadFormData } from "@/lib/cms/route-guard";
import { analyzeImage } from "@/lib/cms/image-analyze";
import { EDITOR_EVENTS, logEditorEvent } from "@/lib/editor/telemetry";
import { withErrorHandling } from "@/lib/with-error-handling";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

// Module 9.6 - ONE upload endpoint for every CMS image slot (logo, favicon, section image, OG image).
// Same shape as the case-studies / products upload routes: the shared checkStorageQuota gate
// (lib/storage-quota.ts, extracted by 6.3/9.2) runs BEFORE Cloudinary; storageUsedBytes is
// incremented only after a successful upload.
async function handler(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, userId } = guard;
  const limited = await checkUploadRateLimit(tenantId, userId);
  if (limited) return limited as NextResponse;

  const formData = await readUploadFormData(req);
  if (formData instanceof Response) return formData as NextResponse;
  const file = formData.get("file");
  if (!(file instanceof File)) return cmsApiError(400, "invalid_input", "No file provided.");
  if (!ALLOWED_TYPES.has(file.type)) return cmsApiError(400, "invalid_input", "Only PNG, JPEG, or WEBP images are allowed.");
  if (file.size > MAX_UPLOAD_BYTES) return cmsApiError(400, "file_too_large", "Image must be 5 MB or smaller.");

  if (!(await checkStorageQuota(tenantId, file.size))) {
    return cmsApiError(409, "storage_quota_exceeded", "This tenant's storage plan limit has been reached. Upgrade your plan or remove unused images.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!uploadBytesMatchDeclared(buffer, file.type)) {
    return NextResponse.json({ error: "invalid_input", message: "The file contents do not match an allowed image type.", retryable: false }, { status: 400 });
  }
  const uploadResult = await new Promise<{ secure_url: string; bytes: number; width?: number; height?: number }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ folder: `agrosphere/${tenantId}/cms`, resource_type: "image" }, (error, result) => {
      if (error || !result) return reject(error ?? new Error("Upload failed"));
      resolve({ secure_url: result.secure_url, bytes: result.bytes, width: result.width, height: result.height });
    });
    stream.end(buffer);
  }).catch((err) => {
    console.error("Cloudinary upload failed:", err);
    return null;
  });

  if (!uploadResult) {
    return NextResponse.json({ error: "upload_failed", message: "Upload failed — try again.", retryable: true }, { status: 502 });
  }
  // Module 17.5 (M2): dimensions from Cloudinary (sharp fills any gap), average colour from sharp; all may be null.
  const facts = await analyzeImage(buffer);
  const width = uploadResult.width ?? facts.width;
  const height = uploadResult.height ?? facts.height;
  await recordUploadedAsset(tenantId, uploadResult.secure_url, uploadResult.bytes, { width, height, folder: "cms", avgColor: facts.avgColor });
  await auditImageUpload(tenantId, userId, "settings", uploadResult.bytes);
  logEditorEvent(req, EDITOR_EVENTS.MEDIA_UPLOAD, { status: 200, bytes: uploadResult.bytes });
  return NextResponse.json({ url: uploadResult.secure_url, width: width ?? null, height: height ?? null });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
