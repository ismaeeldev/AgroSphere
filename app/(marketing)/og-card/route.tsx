import { buildOgImage } from "@/lib/og-image";

// Stable URL (no build hash) for the marketing Open Graph / Twitter card. Pages list it explicitly in lib/seo/marketing-meta.ts
// because a page-level openGraph object replaces the hashed file-convention image (opengraph-image.tsx) instead of merging with it.
export const runtime = "nodejs";

export function GET() {
  return buildOgImage("Smart Crop Protection, Powered by AI");
}
