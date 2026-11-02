import type { ReactNode } from "react";
import { assertStorefrontPageEnabled, buildPageMetadata } from "@/lib/storefront/page-config";

// Module 9.6 (SRS 3.10.3 / 3.10.4) - optional-page gate + per-page SEO for precision-dose. A segment layout (not
// the page) so it also runs on client-side navigation into the page and covers every nested route.
// Disabled => this store's tenant-aware 404, same as any unknown URL.
export async function generateMetadata() {
  return buildPageMetadata("precision-dose");
}

export default async function Layout({ children }: { children: ReactNode }) {
  await assertStorefrontPageEnabled("precision-dose");
  return children;
}
