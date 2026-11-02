import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { withCsrfCheck } from "@/lib/csrf";
import { checkStorageQuota } from "@/lib/storage-quota";
import { prisma } from "@/lib/prisma";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { agentApiError, guardAgentsRoute } from "@/lib/agents/route-guard";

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
  const { tenantId } = guard;

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) return agentApiError(400, "invalid_input", "No file provided.");
  if (!ALLOWED_TYPES.has(file.type)) return agentApiError(400, "invalid_input", "Only PNG, JPEG, or WEBP images are allowed.");
  if (file.size > MAX_UPLOAD_BYTES) return agentApiError(400, "file_too_large", "Image must be 5 MB or smaller.");

  if (!(await checkStorageQuota(tenantId, file.size))) {
    return agentApiError(409, "storage_quota_exceeded", "This tenant's storage plan limit has been reached. Upgrade your plan or remove unused images.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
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

  await prisma.tenant.update({ where: { id: tenantId }, data: { storageUsedBytes: { increment: uploadResult.bytes } } });
  return NextResponse.json({ url: uploadResult.secure_url });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
