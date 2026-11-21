"use client";

import { useCallback, useState, type ImgHTMLAttributes, type ReactNode } from "react";

// A tenant-supplied product image can 404 (deleted from Cloudinary, bad URL). A bare <img> then shows
// the browser's broken-image icon; this swaps in `fallback` instead. The ref callback also catches an
// image that already failed BEFORE hydration (onError never fires for it).
export function SafeImg({
  fallback,
  alt,
  ...props
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "onError"> & { alt: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const ref = useCallback((el: HTMLImageElement | null) => {
    if (el && el.complete && el.naturalWidth === 0) setFailed(true);
  }, []);
  if (failed) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote (Cloudinary)
  return <img ref={ref} alt={alt} onError={() => setFailed(true)} {...props} />;
}
