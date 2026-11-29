import { createHash } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { prisma } from "@/lib/prisma";
import { forgetAssetRow, rememberReservedAsset } from "@/lib/storage-assets";
import { getStorageQuotaStatus } from "@/lib/storage-quota";
import { AI_POLICIES, callWithPolicy } from "@/lib/ai/resilience";
import { destroyAuthenticated, uploadAuthenticated } from "@/lib/cloudinary/signed-delivery";

// Module 12.1 - Cloudinary + storage-quota seam for the import engine. Everything vendor-facing is
// behind the ImportStorage interface so tests inject a fake.

export interface UploadedAsset {
  url: string;
  bytes: number;
}

export interface ImportStorage {
  /** Fresh read of the tenant's CURRENT usage against the plan cap (never a batch-start snapshot). */
  hasRoom(tenantId: string, incomingBytes: number): Promise<boolean>;
  /** Atomically adds the bytes to Tenant.storageUsedBytes only while the cap still holds. */
  reserve(tenantId: string, bytes: number): Promise<boolean>;
  release(tenantId: string, bytes: number): Promise<void>;
  uploadImage(tenantId: string, buffer: Buffer, publicId: string): Promise<UploadedAsset>;
  uploadLabel(tenantId: string, buffer: Buffer, publicId: string): Promise<UploadedAsset>;
  destroy(url: string, kind: "image" | "label"): Promise<void>;
}

/** Stable per (job, row, slot): a re-run of the same row overwrites the same asset instead of duplicating it. */
export function assetPublicId(jobId: string, rowNumber: number, slot: string): string {
  return `imp-${createHash("sha256").update(`${jobId}:${rowNumber}:${slot}`).digest("hex").slice(0, 24)}`;
}

let configured = false;
function ensureConfigured() {
  if (configured) return;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  configured = true;
}

export const realStorage: ImportStorage = {
  async hasRoom(tenantId, incomingBytes) {
    return (await getStorageQuotaStatus(tenantId, incomingBytes)).allowed;
  },

  async reserve(tenantId, bytes) {
    const status = await getStorageQuotaStatus(tenantId, 0); // fresh cap for the tenant's plan
    if (status.capBytes <= 0) return false;
    const updated = await prisma.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = "storageUsedBytes" + ${bytes}::bigint WHERE "id" = ${tenantId} AND "storageUsedBytes" + ${bytes}::bigint <= ${status.capBytes}::bigint`;
    return updated === 1;
  },

  async release(tenantId, bytes) {
    if (bytes <= 0) return;
    await prisma.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = GREATEST(0, "storageUsedBytes" - ${bytes}::bigint) WHERE "id" = ${tenantId}`;
  },

  async uploadImage(tenantId, buffer, publicId) {
    ensureConfigured();
    return callWithPolicy(AI_POLICIES.cloudinaryUpload, () =>
      new Promise<UploadedAsset>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: `agrosphere/${tenantId}/products`, resource_type: "image", public_id: publicId, overwrite: true },
          (error, result) => {
            if (error || !result) return reject(error ?? new Error("Upload failed"));
            resolve({ url: result.secure_url, bytes: result.bytes });
          },
        );
        stream.end(buffer);
      }),
    ).then(async (r) => { await rememberReservedAsset(tenantId, r.url, r.bytes).catch(() => undefined); return r; });
  },

  async uploadLabel(tenantId, buffer, publicId) {
    // SIGNED delivery: stored as an authenticated asset (Module 11.1's shared helper).
    const r = await callWithPolicy(AI_POLICIES.cloudinaryUpload, () =>
      uploadAuthenticated(buffer, { folder: `agrosphere/${tenantId}/labels`, resourceType: "auto", publicId }),
    );
    await rememberReservedAsset(tenantId, r.url, r.bytes).catch(() => undefined);
    return { url: r.url, bytes: r.bytes };
  },

  async destroy(url, kind) {
    ensureConfigured();
    const tid = /agrosphere\/([^/]+)\//.exec(url)?.[1];
    if (tid) await forgetAssetRow(tid, url).catch(() => undefined); // the engine releases the reserved bytes itself
    if (kind === "label") {
      await destroyAuthenticated(url);
      return;
    }
    const m = /\/image\/upload\/(?:v\d+\/)?(.+?)(?:\.[a-z0-9]+)?$/i.exec(url);
    if (m) await cloudinary.uploader.destroy(decodeURIComponent(m[1]), { resource_type: "image", invalidate: true }).catch(() => undefined);
  },
};
