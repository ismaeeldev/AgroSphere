import type { Metadata } from "next";

// Per-page SEO for the marketing site: canonical + Open Graph/Twitter that mirror the page title and description.
// metadataBase is set once in app/(marketing)/layout.tsx, so these paths resolve to absolute URLs. The OG image is app/(marketing)/opengraph-image.tsx. It is listed explicitly
// because a page-level openGraph object replaces the file-convention image instead of merging with it.
const OG_IMAGE = "/og-card";

export function withSeo(path: string, meta: Metadata & { title: string; description: string }): Metadata {
  const title = `${meta.title} | AgroSphere`;
  return {
    ...meta,
    alternates: { canonical: path },
    openGraph: { images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: "AgroSphere: smart crop protection" }], type: "website", siteName: "AgroSphere", locale: "en", url: path, title, description: meta.description },
    twitter: { images: [OG_IMAGE], card: "summary_large_image", title, description: meta.description },
  };
}
