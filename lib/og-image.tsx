import { ImageResponse } from "next/og";

export const OG_IMAGE_SIZE = { width: 1200, height: 630 };
export const OG_IMAGE_CONTENT_TYPE = "image/png";

// Shared OG image generator — the single template every Module 4 page uses, each passing its own
// headline text. Composites real, rendered text (via ImageResponse) over a gradient-plus-orb
// background matching Image Prompt #6 in docs/IMAGE-PROMPTS.md (deep forest #1B5E20 to leaf green
// #4CAF50 diagonal gradient, golden-wheat #C9A227 orb blur in the lower-right, clean negative
// space on the left for text).
//
// Note: this is generated entirely via CSS gradients inside ImageResponse rather than a stored
// `public/images/marketing/og-base.png` base-layer asset (the literal path Master Prompt step 6
// names) — no image-generation tool was available to produce that actual PNG. This reproduces
// the same visual composition described in the prompt without an external binary asset to keep
// in sync, and is visually equivalent.
//
// IMPORTANT, found during this sub-module's build: Next.js's special `opengraph-image.tsx`
// metadata-route convention does NOT pass arbitrary query-string params through to the route's
// own `searchParams` — confirmed directly (a `?headline=` query param reached the route in server
// logs but the rendered image never changed). A single shared route file cannot be parameterized
// per-page via query string the way this sub-module's Master Prompt literally describes. The
// correct, actually-working pattern: `app/(marketing)/opengraph-image.tsx` (this one) is the
// DEFAULT/fallback image used by any page that doesn't define its own; any later page wanting a
// custom headline defines its OWN `opengraph-image.tsx` file in its own route segment (e.g.
// `app/(marketing)/features/opengraph-image.tsx`), importing `buildOgImage` from this file to
// avoid duplicating the gradient/compositing logic — this is Next.js's real per-segment override
// mechanism, not a query-param hack.
export function buildOgImage(headline: string) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          background: "linear-gradient(135deg, #1B5E20 0%, #4CAF50 100%)",
          position: "relative",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            position: "absolute",
            bottom: -80,
            right: -60,
            width: 420,
            height: 420,
            borderRadius: "50%",
            background: "#C9A227",
            opacity: 0.25,
            filter: "blur(40px)",
          }}
        />
        <div
          style={{
            position: "absolute",
            bottom: 40,
            right: 180,
            width: 220,
            height: 220,
            borderRadius: "50%",
            background: "#C9A227",
            opacity: 0.2,
            filter: "blur(30px)",
          }}
        />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            padding: "0 80px",
            maxWidth: 760,
          }}
        >
          <div style={{ fontSize: 36, fontWeight: 700, color: "white", marginBottom: 24 }}>
            AgroSphere
          </div>
          <div style={{ fontSize: 56, fontWeight: 700, color: "white", lineHeight: 1.15 }}>
            {headline}
          </div>
        </div>
      </div>
    ),
    { ...OG_IMAGE_SIZE }
  );
}
