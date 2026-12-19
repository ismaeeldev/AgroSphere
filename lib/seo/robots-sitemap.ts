// Module 15.3 production review - per-host robots.txt and sitemap.xml rules (pure). The host decides the interface:
//   platform host (admin.<root>)  -> never indexed
//   root domain                   -> marketing site, indexable, sitemap of public marketing pages
//   <tenant>.<root>               -> that tenant's storefront; sitemap lists ITS pages only (never another tenant's)
//   any staging deployment        -> never indexed (NEXT_PUBLIC_IS_STAGING)
import { productPath } from "@/lib/product-slug";
export type SiteKind = "platform" | "marketing" | "tenant";

export function classifyHost(host: string, rootDomain: string, platformHost: string): SiteKind {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (h === platformHost.toLowerCase()) return "platform";
  if (h === rootDomain.toLowerCase()) return "marketing";
  return "tenant";
}

export interface RobotsRule { userAgent: string; allow?: string[]; disallow?: string[] }
export interface RobotsPlan { rules: RobotsRule[]; sitemap?: string }

export const TENANT_DISALLOW = ["/api/", "/dashboard", "/checkout", "/profile", "/cart", "/login", "/signup", "/verify-email", "/newsletter"];
/** Metadata for private/transactional pages: robots.txt Disallow alone does not keep a URL out of the index, a noindex tag does. */
export const NOINDEX_METADATA = { robots: { index: false, follow: false } } as const;
export const MARKETING_DISALLOW = ["/api/", "/super-admin", "/marketing-preview", "/get-started"];

export function robotsPlan(o: { host: string; rootDomain: string; platformHost: string; isStaging: boolean; https: boolean }): RobotsPlan {
  if (o.isStaging) return { rules: [{ userAgent: "*", disallow: ["/"] }] };
  const kind = classifyHost(o.host, o.rootDomain, o.platformHost);
  if (kind === "platform") return { rules: [{ userAgent: "*", disallow: ["/"] }] };
  const origin = `${o.https ? "https" : "http"}://${o.host.toLowerCase().replace(/\.$/, "")}`;
  return { rules: [{ userAgent: "*", allow: ["/"], disallow: kind === "marketing" ? MARKETING_DISALLOW : TENANT_DISALLOW }], sitemap: `${origin}/sitemap.xml` };
}

export const MARKETING_PATHS = ["/", "/features", "/pricing", "/faq", "/changelog", "/about", "/contact", "/demo", "/integrations", "/security", "/privacy", "/terms", "/dpa", "/report"];

export interface TenantSitemapInput {
  origin: string;
  disabledPages: string[]; // PageConfig keys switched off (e.g. "case-studies")
  products: { id: string; name?: string; updatedAt?: Date }[];
  caseStudies: { id: string; updatedAt?: Date }[];
  /** F-2145: active, visible bundles (the storefront list's rows). Omitted = none listed. */
  bundles?: { id: string; updatedAt?: Date }[];
  plan?: string; // tenant plan tier; omitted = no plan-based filtering
  aboutLive?: boolean; // SF3: the About page is published and enabled
  /** 17.13: PUBLISHED custom pages only (count bounded by the plan cap); each is listed at /p/<slug>. Unpublished pages never appear. */
  customPages?: { slug: string; updatedAt?: Date }[];
}
export interface SitemapEntry { url: string; lastModified?: Date }

export function tenantSitemap(i: TenantSitemapInput): SitemapEntry[] {
  const on = (k: string) => !i.disabledPages.includes(k);
  const e: SitemapEntry[] = [{ url: `${i.origin}/` }, { url: `${i.origin}/products` }];
  for (const p of i.products) e.push({ url: `${i.origin}${p.name ? productPath(p.id, p.name) : "/products/" + p.id}`, lastModified: p.updatedAt });
  // SF-A: /returns is a public policy page; /bundles is Standard+ (a Startup store has none) and switchable.
  e.push({ url: `${i.origin}/returns` });
  if (i.plan !== "startup" && on("bundles")) {
    e.push({ url: `${i.origin}/bundles` });
    for (const b of i.bundles ?? []) e.push({ url: `${i.origin}/bundles/${b.id}`, lastModified: b.updatedAt });
  }
  if (on("case-studies")) {
    e.push({ url: `${i.origin}/case-studies` });
    for (const c of i.caseStudies) e.push({ url: `${i.origin}/case-studies/${c.id}`, lastModified: c.updatedAt });
  }
  if (i.aboutLive && on("about")) e.push({ url: `${i.origin}/about` });
  // Module 10.3: /nearby-help is Standard+; a Startup store serves the locked card there, so it is not advertised.
  const nearbyLocked = i.plan === "startup";
  for (const k of ["nearby-help", "precision-dose"]) {
    if (k === "nearby-help" && nearbyLocked) continue;
    if (on(k)) e.push({ url: `${i.origin}/${k}` });
  }
  for (const c of i.customPages ?? []) e.push({ url: `${i.origin}/p/${c.slug}`, lastModified: c.updatedAt });
  return e;
}

export function marketingSitemap(origin: string): SitemapEntry[] {
  return MARKETING_PATHS.map((p) => ({ url: p === "/" ? `${origin}/` : `${origin}${p}` }));
}
