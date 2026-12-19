// Marketing shell + SEO regression (no DB, no network). Run: npx tsx tests/marketing/marketing-shell-seo.test.mts
// 1. every internal href in navbar/footer/breadcrumbs resolves to an existing app/(marketing) route (no dead nav links)
// 2. every indexable page has a unique title + description through withSeo, with a canonical equal to its own route
// 3. the marketing sitemap lists exactly the public pages and none of the private ones
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..", "..");
const imp = (rel: string) => import(pathToFileURL(path.join(root, rel)).href);
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => (c ? pass++ : fails.push(m));
const mk = path.join(root, "app/(marketing)");

const nav = await imp("components/marketing/layout/nav-data.ts");
const seo = await imp("lib/seo/robots-sitemap.ts");

// 1. hrefs
const routeExists = (href: string) => {
  const p = href.split("#")[0].split("?")[0];
  if (p === "/") return existsSync(path.join(mk, "marketing-preview/page.tsx")); // "/" is rewritten to marketing-preview
  return existsSync(path.join(mk, p.slice(1), "page.tsx"));
};
for (const h of nav.allShellHrefs()) ok(routeExists(h), `shell href ${h} has no app/(marketing) page`);
for (const p of Object.keys(nav.PAGE_NAMES)) ok(routeExists(p), `PAGE_NAMES route ${p} has no page`);
for (const g of nav.NAV_GROUPS) for (const i of g.items) ok(i.description.length > 10 && i.description.length < 80, `nav description for ${i.href} should be one short line`);
const footerSrc = readFileSync(path.join(root, "components/marketing/layout/MarketingFooter.tsx"), "utf8");
for (const m of footerSrc.matchAll(/href="(\/[^"]*)"/g)) ok(routeExists(m[1]), `MarketingFooter literal href ${m[1]} has no page`);

// 2. SEO uniqueness
const pages = readdirSync(mk, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(path.join(mk, d.name, "page.tsx"))).map((d) => d.name);
const titles = new Map<string, string>();
const descs = new Map<string, string>();
for (const name of pages) {
  if (name === "get-started") { /* application form: indexable false via robots.txt, still must have meta */ }
  const src = readFileSync(path.join(mk, name, "page.tsx"), "utf8");
  const m = src.match(/withSeo\(\s*"([^"]+)"\s*,\s*\{([\s\S]*?)\}\s*\)/);
  if (!m) { ok(name === "marketing-preview" ? true : false, `${name}: no withSeo(...) call`); continue; }
  const canonical = m[1];
  const t = m[2].match(/title:\s*"([^"]*)"/)?.[1];
  const d = m[2].match(/description:\s*"([^"]*)"/)?.[1];
  ok(!!t && !!d, `${name}: withSeo needs a literal title and description`);
  if (name !== "marketing-preview") ok(canonical === `/${name}`, `${name}: canonical ${canonical} must equal its route`);
  if (t) { ok(!titles.has(t), `${name}: title "${t}" duplicates ${titles.get(t)}`); titles.set(t, name); ok(t.length <= 60, `${name}: title over 60 chars`); }
  if (d) { ok(!descs.has(d), `${name}: description duplicates ${descs.get(d)}`); descs.set(d, name); ok(d.length >= 50 && d.length <= 175, `${name}: description length ${d.length} outside 50-175`); }
}

// 3. sitemap
const origin = "https://example.test";
const sm: { url: string }[] = seo.marketingSitemap(origin);
const urls = sm.map((e) => e.url);
for (const p of ["/", "/features", "/pricing", "/faq", "/about", "/contact", "/security", "/privacy", "/terms", "/dpa", "/changelog"]) ok(urls.includes(p === "/" ? `${origin}/` : `${origin}${p}`), `sitemap is missing ${p}`);
for (const p of ["/marketing-preview", "/get-started", "/get-started/status", "/og-card"]) ok(!urls.some((u) => u.startsWith(`${origin}${p}`)), `sitemap must not list ${p}`);
ok(new Set(urls).size === urls.length, "sitemap has duplicate URLs");
for (const u of urls) { const p = u.slice(origin.length) || "/"; ok(routeExists(p), `sitemap URL ${p} has no page`); }
ok(seo.MARKETING_DISALLOW.includes("/marketing-preview") && seo.MARKETING_DISALLOW.includes("/get-started"), "robots must disallow marketing-preview and get-started");

if (fails.length) {
  console.error(`FAIL ${fails.length}\n- ${fails.join("\n- ")}`);
  process.exit(1);
}
console.log(`marketing-shell-seo: ${pass} checks passed`);
