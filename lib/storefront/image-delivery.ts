// SF-B audit: delivery-size Cloudinary URLs for storefront product/bundle imagery.
//
// Uploads are stored as the ORIGINAL asset (up to 5 MB, often 2000 px+). Rendering that file in a 190 px catalog card made a
// page of 8 products download ~12 MB. Cloudinary resizes and re-encodes on the fly when the transformation is inserted right
// after `/image/upload/` (f_auto = WebP/AVIF, q_auto = perceptual quality, c_limit never upscales). The stored URL is never
// changed (the dashboard, edit form and storage accounting keep the original); only the URL handed to <img> is derived.
//
// Anything that is not a plain, untransformed Cloudinary image URL (relative placeholder, other host, `authenticated`
// assets, a URL that already carries a transformation, a PDF) is returned unchanged.

const UPLOAD_SEGMENT = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/;

/** `width` is the CSS width of the largest rendering; the helper asks for 2x for high-density screens, capped at 2400. */
// The bundled demo catalog photos (/images/products/*.png) are ~1.5 MB each. They go through the Next image optimizer (resized WebP/AVIF) so a farmer on 3G
// downloads about 30 KB per card. Widths must be one of Next's default sizes.
const NEXT_IMAGE_WIDTHS = [64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920];
const LOCAL_PRODUCT_IMAGE = /^\/images\/products\/[\w.-]+\.(png|jpe?g)$/i;

export function deliveryImageUrl(url: string | null | undefined, width: number): string | null {
  if (!url) return null;
  if (/\.pdf(\?|$)/i.test(url)) return url;
  if (LOCAL_PRODUCT_IMAGE.test(url)) {
    const want = Math.round(width * 2);
    const w = NEXT_IMAGE_WIDTHS.find((x) => x >= want) ?? 1920;
    return `/_next/image?url=${encodeURIComponent(url)}&w=${w}&q=75`;
  }
  const m = UPLOAD_SEGMENT.exec(url);
  if (!m) return url;
  const w = Math.min(2400, Math.max(32, Math.round(width * 2)));
  return `${m[1]}f_auto,q_auto,c_limit,w_${w}/${m[2]}`;
}

/**
 * F-2168: the social-share (og:image) derivative: a 1200x630 crop of a Cloudinary upload, so a multi-megabyte original never goes into a link preview.
 * Other URLs (local, bundled) are returned unchanged.
 */
export function socialImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = UPLOAD_SEGMENT.exec(url);
  if (!m) return url;
  return `${m[1]}f_auto,q_auto,c_fill,w_1200,h_630/${m[2]}`;
}

// ---- Module 17.5: enum-width responsive delivery + non-destructive focal-point crop. Derived URLs are computed at render time and NEVER stored or accepted as input:
// only the original secure_url is persisted, so the exact-match reference check keeps working.
export const DELIVERY_WIDTHS = [320, 640, 960, 1280, 1920] as const;
export type DeliveryWidth = (typeof DELIVERY_WIDTHS)[number];
export const ASPECT_PRESETS = ["original", "16:9", "4:3", "1:1", "3:4"] as const;
export type AspectPreset = (typeof ASPECT_PRESETS)[number];
export interface FocalCrop { focalX?: number; focalY?: number; aspect?: AspectPreset | string }

/** Smallest enum width >= the wanted CSS width (1920 max). NaN / <=0 -> 640. */
export function snapDeliveryWidth(width: number): DeliveryWidth {
  if (!Number.isFinite(width) || width <= 0) return 640;
  return DELIVERY_WIDTHS.find((w) => w >= width) ?? 1920;
}
const unit = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const isAspect = (a: unknown): a is Exclude<AspectPreset, "original"> => a === "16:9" || a === "4:3" || a === "1:1" || a === "3:4";

/**
 * Cloudinary URL at an ENUM width. With a non-original aspect the image is cropped to that ratio around the focal point (c_fill,g_xy_center with
 * decimal x/y = fraction of the original); otherwise it is only resized (c_limit, never upscaled). Non-Cloudinary / transformed URLs are returned unchanged.
 */
export function deliveryUrlAtWidth(url: string | null | undefined, width: number, crop: FocalCrop = {}): string | null {
  if (!url) return null;
  const m = UPLOAD_SEGMENT.exec(url);
  if (!m) return url;
  const w = snapDeliveryWidth(width);
  if (isAspect(crop.aspect)) {
    const x = unit(crop.focalX, 0.5).toFixed(2);
    const y = unit(crop.focalY, 0.5).toFixed(2);
    return `${m[1]}f_auto,q_auto,ar_${crop.aspect},c_fill,g_xy_center,x_${x},y_${y},w_${w}/${m[2]}`;
  }
  return `${m[1]}f_auto,q_auto,c_limit,w_${w}/${m[2]}`;
}

/** `srcset` over the enum widths up to `maxWidth` (always at least the smallest), each entry through deliveryUrlAtWidth. */
export function deliverySrcSet(url: string | null | undefined, crop: FocalCrop = {}, maxWidth: number = 1920): string | null {
  if (!url || !UPLOAD_SEGMENT.test(url)) return null;
  const widths = DELIVERY_WIDTHS.filter((w) => w <= maxWidth);
  return (widths.length ? widths : [DELIVERY_WIDTHS[0]]).map((w) => `${deliveryUrlAtWidth(url, w, crop)} ${w}w`).join(", ");
}
