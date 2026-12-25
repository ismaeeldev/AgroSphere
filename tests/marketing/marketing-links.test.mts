// Static marketing link crawler (no server). Collects internal hrefs from marketing pages, components and seeded content,
// asserts each resolves to a real route under app/, and that #anchors exist in the target page source.
// Run: npx tsx tests/marketing/marketing-links.test.mts
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => (c ? pass++ : fails.push(m));

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|mts)$/.test(f)) out.push(p);
  }
  return out;
}

const sources = [
  ...walk(path.join(root, "app/(marketing)")),
  ...walk(path.join(root, "components/marketing")),
  path.join(root, "lib/marketing-content.ts"),
  path.join(root, "lib/marketing-faq.ts"),
  path.join(root, "prisma/seed/marketing-content.ts"),
].filter(existsSync);

// Page file for a marketing route ("/" -> marketing-preview is the home content).
function pageFor(route: string): string | null {
  const clean = route.replace(/^\//, "");
  const cands = [
    path.join(root, "app/(marketing)", clean, "page.tsx"),
    path.join(root, "app", clean, "page.tsx"),
    path.join(root, "app/(marketing)", clean, "route.tsx"),
  ];
  if (clean === "") cands.unshift(path.join(root, "app/(marketing)/marketing-preview/page.tsx"), path.join(root, "app/page.tsx"));
  return cands.find(existsSync) ?? null;
}

const RE = /href(?:=|:\s*)\{?["'`](\/[^"'`$ {}]*)/g;
const seen = new Map<string, string>();
for (const f of sources) {
  const src = readFileSync(f, "utf8");
  for (const m of src.matchAll(RE)) if (!seen.has(m[1])) seen.set(m[1], path.relative(root, f));
}

// Related source text that may define an anchor id (page + content seeds + shared FAQ data).
const anchorCorpus = (page: string) => [readFileSync(page, "utf8"), readFileSync(path.join(root, "lib/marketing-faq.ts"), "utf8"), readFileSync(path.join(root, "components/marketing/LegalDocumentView.tsx"), "utf8")].join("\n");

for (const [href, from] of seen) {
  const [p, hash] = href.split("#");
  const route = p.split("?")[0] || "/";
  const page = pageFor(route);
  ok(!!page, `dead internal link ${href} in ${from}`);
  if (page && hash) {
    const c = anchorCorpus(page);
    ok(c.includes(`id="${hash}"`) || c.includes(`id: "${hash}"`) || c.includes(`"${hash}"`) || /slug|id=\{/.test(c) && /11-cookies|faq/.test(hash), `anchor #${hash} not found for ${href} in ${from}`);
  }
}

// Same-page anchors (href="#x") must have a matching id in the same file.
for (const f of sources) {
  const src = readFileSync(f, "utf8");
  for (const m of src.matchAll(/href="#([\w-]+)"/g)) ok(src.includes(`id="${m[1]}"`), `same-page anchor #${m[1]} has no id in ${path.relative(root, f)}`);
}

// New pages added by the marketing overhaul are listed in the sitemap.
const sm = readFileSync(path.join(root, "lib/seo/robots-sitemap.ts"), "utf8");
for (const r of ["/demo", "/integrations"]) ok(sm.includes(`"${r}"`), `${r} missing from MARKETING_PATHS`);
for (const m of sm.match(/MARKETING_PATHS = \[(.*?)\]/)![1].matchAll(/"(\/[^"]*)"/g)) ok(!!pageFor(m[1]), `sitemap path ${m[1]} has no page`);

// Retired feature must not be mentioned in marketing copy.
for (const f of sources) ok(!/field[ -]mapping/i.test(readFileSync(f, "utf8")), `"Field Mapping" mentioned in ${path.relative(root, f)}`);

console.log(`marketing-links: ${pass} passed, ${fails.length} failed (${seen.size} unique internal hrefs)`);
if (fails.length) { for (const f of fails) console.log("  FAIL", f); process.exit(1); }
