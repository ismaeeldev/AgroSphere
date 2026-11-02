import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { withCsrfCheck } from "@/lib/csrf";
import { checkStorageQuota } from "@/lib/storage-quota";
import { prisma } from "@/lib/prisma";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { caseStudyApiError, guardCaseStudiesRoute } from "@/lib/case-studies/route-guard";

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
  const { tenantId } = guard;

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) return caseStudyApiError(400, "invalid_input", "No file provided.");
  if (!ALLOWED_TYPES.has(file.type)) return caseStudyApiError(400, "invalid_input", "Only PNG, JPEG, or WEBP images are allowed.");
  if (file.size > MAX_UPLOAD_BYTES) return caseStudyApiError(400, "file_too_large", "Image must be 5 MB or smaller.");

  if (!(await checkStorageQuota(tenantId, file.size))) {
    return caseStudyApiError(409, "storage_quota_exceeded", "This tenant's storage plan limit has been reached. Upgrade your plan or remove unused images.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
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

  await prisma.tenant.update({ where: { id: tenantId }, data: { storageUsedBytes: { increment: uploadResult.bytes } } });
  return NextResponse.json({ url: uploadResult.secure_url });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
