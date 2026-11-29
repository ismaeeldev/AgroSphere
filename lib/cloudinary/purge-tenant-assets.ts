import { v2 as cloudinary } from "cloudinary";

// Tenant-wide Cloudinary erasure (SRS 2.2.3 / 5.5): when a tenant is hard-deleted, EVERYTHING it uploaded must go, not just
// invoice PDFs. Every upload route stores under agrosphere/<tenantId>/<kind>/ (logo/favicon/CMS, products, labels, categories,
// case studies, officers, ai-documents, diagnosis) and invoices under agrosphere/invoices/<tenantId>/, across resource types
// image/raw/video and delivery types upload/authenticated/private. This sweeps those two prefixes by Admin API prefix delete.
//
// SAFETY: the tenant id is validated against a strict cuid-like pattern and the final prefix is asserted to end in "/" and to
// contain exactly that id, so a bad id can never become "agrosphere/", an empty prefix or a prefix shared with another tenant
// (agrosphere/db/ backups and other tenants' folders are structurally unreachable).

export type PurgeResourceType = "image" | "raw" | "video";
export type PurgeDeliveryType = "upload" | "authenticated" | "private";

const RESOURCE_TYPES: PurgeResourceType[] = ["image", "raw", "video"];
const DELIVERY_TYPES: PurgeDeliveryType[] = ["upload", "authenticated", "private"];
/** cuid / cuid2-like: starts with a lowercase letter, 20-32 lowercase alphanumerics in total (prisma default cuid() is 25). */
const TENANT_ID_RE = /^[a-z][a-z0-9]{19,31}$/;
const MAX_PAGES_PER_COMBO = 50;
const MAX_RETRIES = 4;

export interface CloudinaryAdminLike {
  config: (opts: Record<string, unknown>) => unknown;
  api: {
    delete_resources_by_prefix: (
      prefix: string,
      opts: Record<string, unknown>,
    ) => Promise<{ deleted?: Record<string, string>; partial?: boolean; next_cursor?: string }>;
    delete_folder: (path: string, opts?: Record<string, unknown>) => Promise<unknown>;
    sub_folders: (path: string, opts?: Record<string, unknown>) => Promise<{ folders?: { path: string }[] }>;
  };
}

export interface TenantAssetPurgeResult {
  tenantId: string;
  /** True when every prefix/type combination was swept without an unrecoverable error (folder removal is best effort and not counted). */
  ok: boolean;
  deleted: number;
  calls: number;
  retries: number;
  foldersDeleted: number;
  errors: string[];
}

export interface PurgeOptions {
  client?: CloudinaryAdminLike;
  sleep?: (ms: number) => Promise<void>;
  /** Backoff base in ms (tests pass 0). */
  backoffMs?: number;
}

export function isValidTenantIdForPurge(id: unknown): id is string {
  return typeof id === "string" && TENANT_ID_RE.test(id);
}

/** The two prefixes owned by one tenant. Throws on an invalid id; asserts safety invariants. */
export function tenantAssetPrefixes(tenantId: string): string[] {
  if (!isValidTenantIdForPurge(tenantId)) throw new Error("Refusing Cloudinary purge: invalid tenant id.");
  const prefixes = [`agrosphere/${tenantId}/`, `agrosphere/invoices/${tenantId}/`];
  for (const p of prefixes) {
    if (!p.endsWith("/") || !p.includes(`/${tenantId}/`) || p.split(tenantId).length !== 2 || p === "agrosphere/") {
      throw new Error("Refusing Cloudinary purge: unsafe prefix.");
    }
  }
  return prefixes;
}

let configured = false;
function ensureConfigured(c: CloudinaryAdminLike) {
  if (configured) return;
  c.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  configured = true;
}

function httpCode(err: unknown): number | undefined {
  const e = err as { http_code?: number; error?: { http_code?: number }; status?: number } | null;
  return e?.http_code ?? e?.error?.http_code ?? e?.status;
}
function errMessage(err: unknown): string {
  const e = err as { message?: string; error?: { message?: string } } | null;
  return String(e?.error?.message ?? e?.message ?? err).slice(0, 200);
}
const retryable = (code: number | undefined) => code === 420 || code === 429 || (code !== undefined && code >= 500) || code === undefined;

/**
 * Deletes every Cloudinary asset the tenant owns. Never throws (returns counts + errors); safe to re-run (idempotent).
 */
export async function purgeTenantCloudinaryAssets(tenantId: string, opts: PurgeOptions = {}): Promise<TenantAssetPurgeResult> {
  const result: TenantAssetPurgeResult = { tenantId, ok: false, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [] };
  let prefixes: string[];
  try {
    prefixes = tenantAssetPrefixes(tenantId);
  } catch (err) {
    result.errors.push(errMessage(err));
    return result;
  }
  const client = opts.client ?? (cloudinary as unknown as CloudinaryAdminLike);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const base = opts.backoffMs ?? 500;
  try {
    ensureConfigured(client);
  } catch (err) {
    result.errors.push(`config: ${errMessage(err)}`);
    return result;
  }

  // Runs one Admin API call with retry/backoff on 420/429/5xx/network errors. Throws the last error when exhausted.
  async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      result.calls++;
      try {
        return await fn();
      } catch (err) {
        if (attempt >= MAX_RETRIES || !retryable(httpCode(err))) throw err;
        result.retries++;
        await sleep(base * 2 ** attempt);
      }
    }
  }

  for (const prefix of prefixes) {
    for (const resource_type of RESOURCE_TYPES) {
      for (const type of DELIVERY_TYPES) {
        let cursor: string | undefined;
        let pages = 0;
        for (;;) {
          if (++pages > MAX_PAGES_PER_COMBO) {
            result.errors.push(`${prefix} ${resource_type}/${type}: page cap reached`);
            break;
          }
          try {
            const r = await withRetry(() =>
              client.api.delete_resources_by_prefix(prefix, { resource_type, type, invalidate: true, ...(cursor ? { next_cursor: cursor } : {}) }),
            );
            result.deleted += Object.values(r?.deleted ?? {}).filter((v) => v === "deleted").length;
            cursor = r?.next_cursor;
            if (!cursor && !r?.partial) break;
          } catch (err) {
            result.errors.push(`${prefix} ${resource_type}/${type}: ${httpCode(err) ?? "?"} ${errMessage(err)}`);
            break;
          }
        }
      }
    }
  }

  // Folders: best effort, deepest first, only after the assets are gone. A failure here never marks the purge as failed.
  for (const root of [`agrosphere/${tenantId}`, `agrosphere/invoices/${tenantId}`]) {
    try {
      const paths: string[] = [];
      const walk = async (p: string, depth: number): Promise<void> => {
        if (depth > 4 || paths.length > 200) return;
        let subs: { path: string }[] = [];
        try {
          subs = (await withRetry(() => client.api.sub_folders(p))).folders ?? [];
        } catch {
          return;
        }
        for (const s of subs) {
          if (typeof s.path === "string" && s.path.startsWith(`${root}/`)) await walk(s.path, depth + 1);
        }
        paths.push(p);
      };
      await walk(root, 0);
      for (const p of paths) {
        try {
          await withRetry(() => client.api.delete_folder(p));
          result.foldersDeleted++;
        } catch {
          /* already gone / not empty: best effort */
        }
      }
    } catch {
      /* best effort */
    }
  }

  result.ok = result.errors.length === 0;
  return result;
}
