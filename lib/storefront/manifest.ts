import type { MetadataRoute } from "next";

// SF-C task 4: pure builder for the per-host web app manifest (app/manifest.ts feeds it with the tenant's cached chrome + theme).
// No I/O here so the shape, isolation and fallback rules are unit-testable.

const CLOUDINARY_HOST = "res.cloudinary.com";
const PLATFORM_NAME = "AgroSphere";
const PLATFORM_PRIMARY = "#1B5E20";
/** The light-palette --background token (the tenant override never redefines it). */
export const MANIFEST_BACKGROUND = "#ffffff";
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

type Icon = NonNullable<MetadataRoute.Manifest["icons"]>[number];

/** Only the tenant's uploaded Cloudinary assets are ever advertised as an app icon (never an arbitrary host). */
export function isCloudinaryIconUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === CLOUDINARY_HOST;
  } catch {
    return false;
  }
}

function iconType(src: string): string | undefined {
  const ext = new URL(src).pathname.split(".").pop()?.toLowerCase();
  return ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : ext === "svg" ? "image/svg+xml" : undefined;
}

export function manifestShortName(name: string): string {
  return name.length > 12 ? name.slice(0, 12).trimEnd() : name;
}

export function buildStorefrontManifest(input: {
  tenantName: string | null | undefined;
  primaryColor: string | null | undefined;
  logoUrl?: string | null;
  faviconUrl?: string | null;
}): MetadataRoute.Manifest {
  const name = (input.tenantName ?? "").replace(CONTROL_CHARS, " ").trim() || "Store";
  const icons: Icon[] = [];
  for (const url of [input.logoUrl, input.faviconUrl]) {
    if (isCloudinaryIconUrl(url) && !icons.some((i) => i.src === url)) {
      const type = iconType(url);
      icons.push({ src: url, sizes: "any", purpose: "any", ...(type ? { type } : {}) });
    }
  }
  // Bundled fallback (no tenant asset): the platform favicon, so install prompts always have an icon.
  // PNG sizes are what Android install prompts and home-screen icons need; the SVG stays as the scalable entry.
  if (icons.length === 0) {
    icons.push(
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/brand/agrosphere-favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }
    );
  }
  return {
    id: "/",
    name,
    short_name: manifestShortName(name),
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "en",
    background_color: MANIFEST_BACKGROUND,
    theme_color: input.primaryColor && HEX.test(input.primaryColor) ? input.primaryColor : PLATFORM_PRIMARY,
    icons,
    categories: ["shopping", "business"],
    shortcuts: [
      { name: "Shop products", short_name: "Products", url: "/products" },
      { name: "My cart", short_name: "Cart", url: "/cart" },
      { name: "Diagnose a crop problem", short_name: "Diagnose", url: "/diagnose" },
    ],
  };
}

export function buildPlatformManifest(): MetadataRoute.Manifest {
  return buildStorefrontManifest({ tenantName: PLATFORM_NAME, primaryColor: PLATFORM_PRIMARY });
}
