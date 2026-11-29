import { NextRequest, NextResponse } from "next/server";
import { uploadBytesMatchDeclared } from "@/lib/upload-sniff";
import { auditImageUpload } from "@/lib/audit/write";
import { recordUploadedAsset } from "@/lib/storage-assets";
import { v2 as cloudinary } from "cloudinary";
import { withCsrfCheck } from "@/lib/csrf";
import { checkStorageQuota } from "@/lib/storage-quota";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { checkUploadRateLimit, readUploadFormData } from "@/lib/cms/route-guard";
import { agentApiError, guardAgentsRoute } from "@/lib/agents/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

// Officer photo upload for the Add Officer "create" step. Same Cloudinary stream + storage-quota
// pattern as the products upload route; folder agrosphere/{tenantId}/officers. The upload is
// attributed to the uploading tenant's quota even though the Officer row is shared.
async function handler(req: NextRequest) {
  const guard = await guardAgentsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const limited = await checkUploadRateLimit(tenantId, actor.id);
  if (limited) return limited as NextResponse;

  const formData = await readUploadFormData(req);
  if (formData instanceof Response) return formData as NextResponse;
  const file = formData.get("file");
  if (!(file instanceof File)) return agentApiError(400, "invalid_input", "No file provided.");
  if (!ALLOWED_TYPES.has(file.type)) return agentApiError(400, "invalid_input", "Only PNG, JPEG, or WEBP images are allowed.");
  if (file.size > MAX_UPLOAD_BYTES) return agentApiError(400, "file_too_large", "Image must be 5 MB or smaller.");

  if (!(await checkStorageQuota(tenantId, file.size))) {
    return agentApiError(409, "storage_quota_exceeded", "This tenant's storage plan limit has been reached. Upgrade your plan or remove unused images.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!uploadBytesMatchDeclared(buffer, file.type)) {
    return NextResponse.json({ error: "invalid_input", message: "The file contents do not match an allowed image type.", retryable: false }, { status: 400 });
  }
  const uploadResult = await new Promise<{ secure_url: string; bytes: number }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ folder: `agrosphere/${tenantId}/officers`, resource_type: "image" }, (error, result) => {
      if (error || !result) return reject(error ?? new Error("Upload failed"));
      resolve({ secure_url: result.secure_url, bytes: result.bytes });
    });
    stream.end(buffer);
  }).catch((err) => {
    console.error("Cloudinary upload failed:", err);
    return null;
  });

  if (!uploadResult) {
    return NextResponse.json({ error: "upload_failed", message: "Photo upload failed. Please try again.", retryable: true }, { status: 502 });
  }

  await recordUploadedAsset(tenantId, uploadResult.secure_url, uploadResult.bytes);
  await auditImageUpload(tenantId, actor.id, "agents", uploadResult.bytes);
  return NextResponse.json({ url: uploadResult.secure_url });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
