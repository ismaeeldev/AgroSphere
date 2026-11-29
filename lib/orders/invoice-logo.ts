import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PdfJpeg } from "./pdf-writer";

// Invoice logo: the store's own logo (a Cloudinary upload) or, for the public demo store, the AgroSphere mark. Fetched server-side with a short
// timeout and a size cap, only from https res.cloudinary.com (never an arbitrary host), then flattened onto white and re-encoded as a plain RGB JPEG
// that the PDF writer can embed. Any failure returns null: the invoice then shows a monogram instead, and is never blocked by a logo problem.
const MAX_BYTES = 3 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 5000;
export const PLATFORM_LOGO_KEY = "platform";

export function isInvoiceLogoUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "res.cloudinary.com";
  } catch {
    return false;
  }
}

async function readSource(key: string): Promise<Buffer | null> {
  if (key === PLATFORM_LOGO_KEY) return readFile(path.join(process.cwd(), "public", "brand", "icon-512.png"));
  if (!isInvoiceLogoUrl(key)) return null;
  const res = await fetch(key, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: "error" });
  if (!res.ok) return null;
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > 0 && buf.length <= MAX_BYTES ? buf : null;
}

export async function loadInvoiceLogo(key: string | undefined): Promise<PdfJpeg | null> {
  if (!key) return null;
  try {
    const src = await readSource(key);
    if (!src) return null;
    const { default: sharp } = await import("sharp");
    const { data, info } = await sharp(src, { limitInputPixels: 40_000_000 })
      .flatten({ background: "#ffffff" })
      .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    return null;
  }
}
