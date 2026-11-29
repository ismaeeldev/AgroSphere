// SD-409: Cloudinary asset manifest. Cloudinary is not backed up by the DB dump, so the daily job also stores a manifest
// (public_id, resource/delivery type, version, bytes, checksum-ish etag) of every asset under agrosphere/ in backup storage.
// The manifest lets an operator detect/diff lost assets and re-request them; it does NOT contain the binaries (use Cloudinary
// backup add-on / auto-backup for that; see docs/backup-disaster-recovery.md). Best effort: failure alerts but never blocks the DB backup.
import { v2 as cloudinary } from "cloudinary";

export interface AssetRow { publicId: string; resourceType: string; type: string; version: number | null; bytes: number | null; format: string | null; etag: string | null }
export interface AssetLister { list(resourceType: string, type: string, cursor?: string): Promise<{ rows: AssetRow[]; next?: string }> }

export function cloudinaryLister(): AssetLister | null {
  const { CLOUDINARY_CLOUD_NAME: cloud_name, CLOUDINARY_API_KEY: api_key, CLOUDINARY_API_SECRET: api_secret } = process.env;
  if (!cloud_name || !api_key || !api_secret) return null;
  cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
  return {
    async list(resourceType, type, cursor) {
      const r = await cloudinary.api.resources({ resource_type: resourceType, type, prefix: "agrosphere/", max_results: 500, next_cursor: cursor });
      return {
        rows: (r.resources ?? []).map((x: Record<string, unknown>) => ({ publicId: String(x.public_id), resourceType, type, version: (x.version as number) ?? null, bytes: (x.bytes as number) ?? null, format: (x.format as string) ?? null, etag: (x.etag as string) ?? null })),
        next: r.next_cursor,
      };
    },
  };
}

export async function buildAssetManifest(lister: AssetLister, maxPages = 200): Promise<{ rows: AssetRow[]; truncated: boolean }> {
  const rows: AssetRow[] = [];
  let truncated = false;
  for (const rt of ["image", "raw", "video"]) {
    for (const t of ["upload", "authenticated", "private"]) {
      let cursor: string | undefined;
      for (let page = 0; ; page++) {
        if (page >= maxPages) { truncated = true; break; }
        let res;
        try { res = await lister.list(rt, t, cursor); }
        catch (e) {
          // Cloudinary returns an error for an empty/unsupported combination (e.g. video/private); only a real failure on the main combination matters.
          if (rt === "image" && t === "upload") throw e;
          break;
        }
        rows.push(...res.rows);
        if (!res.next) break;
        cursor = res.next;
      }
    }
  }
  return { rows, truncated };
}
