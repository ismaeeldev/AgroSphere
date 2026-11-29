import { v2 as cloudinary } from "cloudinary";

// Shared SIGNED / AUTHENTICATED Cloudinary delivery helper (Module 11.1; reused by Module 11.3's
// diagnosis images). Assets are uploaded with type "authenticated": the plain URL Cloudinary
// returns (`.../<resource_type>/authenticated/v123/<public_id>`) answers 401/404 to anyone
// without a signature, so storing it in the DB is safe. Viewing/downloading always goes through
// signedDeliveryUrl(), which mints a short-lived, signed URL after the caller has already passed
// its own tenant/role guards. Never persist the signed URL itself.

export type CloudinaryResourceType = "image" | "raw" | "video";

export interface AuthenticatedUploadResult {
  /** Base URL (type=authenticated, NOT signed): safe to store, unusable without a signature. */
  url: string;
  publicId: string;
  resourceType: CloudinaryResourceType;
  bytes: number;
}

export interface CloudinaryLike {
  config: (opts: Record<string, unknown>) => unknown;
  uploader: {
    upload_stream: (
      opts: Record<string, unknown>,
      cb: (err: unknown, res?: { secure_url: string; public_id: string; resource_type: string; bytes: number }) => void,
    ) => { end: (buf: Buffer) => void };
  };
  utils: {
    private_download_url: (publicId: string, format: string, opts: Record<string, unknown>) => string;
  };
}

let configured = false;
function ensureConfigured(c: CloudinaryLike) {
  if (configured) return;
  c.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  configured = true;
}

/** Uploads a buffer as an AUTHENTICATED (never public) asset. `client` is injectable for tests. */
export function uploadAuthenticated(
  buffer: Buffer,
  opts: { folder: string; resourceType?: CloudinaryResourceType | "auto"; /** Stable id: a retried upload overwrites the same asset instead of duplicating it. */ publicId?: string },
  client: CloudinaryLike = cloudinary as unknown as CloudinaryLike,
): Promise<AuthenticatedUploadResult> {
  ensureConfigured(client);
  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream(
      {
        folder: opts.folder,
        resource_type: opts.resourceType ?? "auto",
        type: "authenticated",
        ...(opts.publicId ? { public_id: opts.publicId, overwrite: true } : {}),
      },
      (error, result) => {
        if (error || !result) return reject(error ?? new Error("Upload failed"));
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          resourceType: result.resource_type as CloudinaryResourceType,
          bytes: result.bytes,
        });
      },
    );
    stream.end(buffer);
  });
}

/** Extracts resource type + public id from a stored authenticated URL. Returns null if it is not one. */
export function parseAuthenticatedUrl(
  url: string,
): { resourceType: CloudinaryResourceType; publicId: string; version?: string; format: string } | null {
  const m = /\/(image|raw|video)\/authenticated\/(?:s--[\w-]+--\/)?(?:v(\d+)\/)?(.+)$/.exec(url);
  if (!m) return null;
  const full = decodeURIComponent(m[3]);
  // Image/video delivery URLs end in ".<format>" but the Cloudinary public_id does NOT include it (raw ids do). Using the
  // extension-bearing id made destroy / Admin lookup / signed download miss the asset (found by the real-vendor test r11c).
  const ext = m[1] === "raw" ? null : /\.([a-z0-9]{2,5})$/i.exec(full);
  return { resourceType: m[1] as CloudinaryResourceType, version: m[2], publicId: ext ? full.slice(0, -ext[0].length) : full, format: ext ? ext[1] : "" };
}

/**
 * Mints a time-limited SIGNED delivery URL for a stored authenticated asset. Default 5 minutes.
 * Callers MUST have verified the requester may see this asset (tenant match + role) first.
 */
export function signedDeliveryUrl(
  storedUrl: string,
  opts: { expiresInSeconds?: number; now?: number } = {},
  client: CloudinaryLike = cloudinary as unknown as CloudinaryLike,
): string {
  const parsed = parseAuthenticatedUrl(storedUrl);
  if (!parsed) throw new Error("Not a Cloudinary authenticated URL; refusing to sign.");
  ensureConfigured(client);
  const expiresAt = Math.floor((opts.now ?? Date.now()) / 1000) + (opts.expiresInSeconds ?? 300);
  // private_download_url signs an API download request with a real expires_at, so the link dies
  // on its own (a plain sign_url signature never expires). Raw assets already carry their
  // extension in the public id; for images the format is the part after the last dot, if any.
  return client.utils.private_download_url(parsed.publicId, parsed.format, {
    resource_type: parsed.resourceType,
    type: "authenticated",
    expires_at: expiresAt,
    attachment: false,
  });
}

/** True only for a URL that is an authenticated-type delivery URL (i.e. not a public `/upload/` one). */
export function isAuthenticatedDeliveryUrl(url: string): boolean {
  return parseAuthenticatedUrl(url) !== null && !/\/upload\//.test(url);
}

/**
 * 14.5: size in bytes of a stored authenticated asset via the Admin API (0 when unknown/unreachable). Read BEFORE destroy so
 * retention can decrement Tenant.storageUsedBytes by what was really stored (DiagnosisRequest keeps no size column).
 */
export async function authenticatedAssetBytes(
  storedUrl: string,
  client: { config: CloudinaryLike["config"]; api: { resource: (id: string, o: Record<string, unknown>) => Promise<{ bytes?: number }> } } = cloudinary as never,
): Promise<number> {
  const parsed = parseAuthenticatedUrl(storedUrl);
  if (!parsed) return 0;
  try {
    ensureConfigured(client as unknown as CloudinaryLike);
    const r = await client.api.resource(parsed.publicId, { resource_type: parsed.resourceType, type: "authenticated" });
    return typeof r?.bytes === "number" && r.bytes > 0 ? r.bytes : 0;
  } catch {
    return 0;
  }
}

/** Best-effort removal of a stored authenticated asset (used on document delete / failed row insert). */
export async function destroyAuthenticated(
  storedUrl: string,
  client: { config: CloudinaryLike["config"]; uploader: { destroy: (id: string, o: Record<string, unknown>) => Promise<unknown> } } = cloudinary as never,
): Promise<boolean> {
  const parsed = parseAuthenticatedUrl(storedUrl);
  if (!parsed) return false;
  ensureConfigured(client as unknown as CloudinaryLike);
  try {
    await client.uploader.destroy(parsed.publicId, { resource_type: parsed.resourceType, type: "authenticated", invalidate: true });
    return true;
  } catch (err) {
    console.error("Cloudinary destroy failed:", err);
    return false;
  }
}
