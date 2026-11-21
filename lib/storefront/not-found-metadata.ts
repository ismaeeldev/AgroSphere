import type { Metadata } from "next";

// SF-C task 1: metadata for a storefront detail page whose entity is missing (unknown id, draft, foreign tenant, gated).
// Segment layouts contribute the LIST page's SEO (title/description/og); a 404 must not inherit it, must not be indexed
// and must not declare a canonical. The HTTP status stays 404 (the page still calls notFound()).
export function notFoundMetadata(label = "Page"): Metadata {
  const title = `${label} not found`;
  const description = "This page could not be found.";
  return {
    title,
    description,
    alternates: { canonical: null },
    openGraph: { title, description },
    robots: { index: false, follow: false },
  };
}
