import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { assertStorefrontPageEnabled, buildPageMetadata } from "@/lib/storefront/page-config";
import { isAboutAvailable } from "@/lib/storefront/about-content";

// SF3: the optional About page. A segment layout (not the page) so the gate runs BEFORE the loading boundary and an unavailable page
// is a real HTTP 404: switched off by the tenant (PageConfig "about", SRS 3.10.3) OR no published "Our story" section yet.
export async function generateMetadata() {
  return buildPageMetadata("about");
}

export default async function Layout({ children }: { children: ReactNode }) {
  await assertStorefrontPageEnabled("about");
  if (!(await isAboutAvailable())) notFound();
  return children;
}
