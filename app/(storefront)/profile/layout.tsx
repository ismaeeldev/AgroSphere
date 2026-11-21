import type { ReactNode } from "react";
import { buildPageMetadata } from "@/lib/storefront/page-config";

// Module 9.6 (SRS 3.10.4) - per-page SEO. /profile is structurally mandatory: no visibility gate here.
export async function generateMetadata() {
  return { ...(await buildPageMetadata("profile")), robots: { index: false, follow: false } };
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
