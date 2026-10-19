import { buildOgImage, OG_IMAGE_SIZE, OG_IMAGE_CONTENT_TYPE } from "@/lib/og-image";

// "edge" runtime is deprecated on this Next.js version (16.4.0) — confirmed via the dev server's
// own startup warning. "nodejs" works identically for ImageResponse generation.
export const runtime = "nodejs";
export const alt = "AgroSphere — Smart Crop Protection";
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;

// Default/fallback OG image for the Marketing Site — see lib/og-image.tsx's header comment for
// why a per-page dynamic headline via query param doesn't work with Next.js's metadata-route
// convention, and how a later page should override this with its own opengraph-image.tsx file.
export default function Image() {
  return buildOgImage("Smart Crop Protection, Powered by AI");
}
