import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { robotsPlan } from "@/lib/seo/robots-sitemap";

// Module 15.3: host-aware robots.txt (marketing / tenant storefront / platform / staging). See lib/seo/robots-sitemap.ts.
export default async function robots(): Promise<MetadataRoute.Robots> {
  const h = await headers();
  const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const plan = robotsPlan({
    host: h.get("host") ?? root,
    rootDomain: root,
    platformHost: process.env.PLATFORM_HOST ?? `admin.${root}`,
    isStaging: process.env.NEXT_PUBLIC_IS_STAGING === "true",
    https: process.env.NODE_ENV === "production",
  });
  return { rules: plan.rules.map((r) => ({ userAgent: r.userAgent, allow: r.allow, disallow: r.disallow })), sitemap: plan.sitemap };
}
