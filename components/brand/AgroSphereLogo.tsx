import { cn } from "@/lib/utils";

// AgroSphere platform brand assets (the new logo and favicon). Served from /public/brand/.
// Used as the placeholder wherever a store has not uploaded its own logo, and across the marketing site,
// the super-admin console and the favicon. A tenant's uploaded logo still takes priority where one exists.
export const AGROSPHERE_LOGO_SRC = "/brand/agrosphere-logo.svg";
export const AGROSPHERE_ICON_SRC = "/brand/agrosphere-favicon.svg";

// The wordmark's artwork is 1640 x 383 (about 4.28 : 1). Height drives width so the lockup never distorts.
const LOGO_RATIO = 1640 / 383;

export function AgroSphereLogo({ height = 28, className }: { height?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static brand SVG from /public, no optimiser needed
    <img
      src={AGROSPHERE_LOGO_SRC}
      alt="AgroSphere"
      width={Math.round(height * LOGO_RATIO)}
      height={height}
      decoding="async"
      className={cn("block h-auto w-auto max-w-none shrink-0", className)}
      style={{ height, width: "auto" }}
    />
  );
}

export function AgroSphereIcon({ size = 32, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static brand SVG from /public
    <img
      src={AGROSPHERE_ICON_SRC}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      decoding="async"
      className={cn("block shrink-0", className)}
      style={{ height: size, width: size }}
    />
  );
}
