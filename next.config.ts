import type { NextConfig } from "next";

// Module 15.3 production review. Notes for the operator (see docs/vercel-config-review.md):
// - CSP + nonce + frame-ancestors are set per request in proxy.ts (Module 14.4); they are NOT repeated here.
// - The headers below are the static, interface-independent ones the proxy does not set.
// - Cloudinary: delivery URLs are served from res.cloudinary.com, so next/image needs that remote pattern.
const SECURITY_HEADERS = [
  // 2 years, subdomains included (every tenant is a subdomain). No `preload`: submitting to the HSTS preload list is a
  // one-way commitment and is left to the operator once the wildcard certificate is proven stable.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Legacy clickjacking backstop for browsers that ignore CSP frame-ancestors (the proxy sets frame-ancestors 'none').
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // camera (diagnosis photo capture) and geolocation (Nearby Help) are first-party only; mic/payment stay off.
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=(self)" },
] as const;

// SECURITY-REVIEW L-3: only THIS deployment's Cloudinary account may be optimised (pathname /<cloud_name>/**), derived from env at build
// time. If the cloud name is unset (or not a plain slug) the previous host-wide pattern is kept so images never silently break.
const CLOUD = (process.env.CLOUDINARY_CLOUD_NAME ?? "").trim();
const CLOUDINARY_PATH = /^[A-Za-z0-9_-]+$/.test(CLOUD) ? `/${CLOUD}/**` : "/**";

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
    // Qualities the app actually requests (hero images ask for 50 and 60); Next only allows listed values.
    qualities: [50, 60, 70, 75],
    remotePatterns: [{ protocol: "https", hostname: "res.cloudinary.com", pathname: CLOUDINARY_PATH }],
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS.map((h) => ({ ...h })) },
      // The impersonation handoff URL carries a session token: never leak it through Referer (declared after the global rule so it wins).
      { source: "/api/impersonation-handoff", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};

export default nextConfig;
