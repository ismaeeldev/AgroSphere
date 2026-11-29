"use client";

import { useState, type ImgHTMLAttributes, type ReactNode } from "react";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// Mirrors the img-src allow-list in the CSP (self, data:, blob:, res.cloudinary.com). Anything else would only be blocked by the
// browser (one console error per image), so it is never requested: the fallback renders instead. No CSP change.
export function isRenderableImageSrc(src: string | null | undefined): src is string {
  if (!src) return false;
  if (src.startsWith("/") || src.startsWith("data:") || src.startsWith("blob:")) return true;
  try {
    return new URL(src).hostname === "res.cloudinary.com";
  } catch {
    return false;
  }
}

/** Dashboard image with a graceful fallback (blocked origin, 404, decode error). Decorative by default. */
export function SafeImg({ src, fallback = null, alt = "", deliveryWidth, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string | null | undefined; fallback?: ReactNode; /** CSS width of the rendering: a Cloudinary original is then requested at delivery size (WebP/AVIF) instead of full size. */ deliveryWidth?: number }) {
  const [failed, setFailed] = useState(false);
  if (failed || !isRenderableImageSrc(src)) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin
    <img src={deliveryWidth ? (deliveryImageUrl(src, deliveryWidth) ?? src) : src} alt={alt} onError={() => setFailed(true)} {...rest} />
  );
}
