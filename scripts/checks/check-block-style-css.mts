// Module 17.7 compiled-CSS check (base-free): every literal Tailwind class that lib/storefront/block-style.ts can emit must exist in the compiled CSS of a
// production build. Usage: NEXT_DIST_DIR=.next-m17h npx next build && npx tsx scripts/checks/check-block-style-css.mts [.next-m17h]
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const dist = process.argv[2] ?? process.env.NEXT_DIST_DIR ?? ".next";
const src = readFileSync("lib/storefront/block-style.ts", "utf8");
// every string literal that sits inside one of the lookup tables / class constants
const classes = new Set<string>();
for (const m of src.matchAll(/"([^"\n]+)"/g)) {
  const lit = m[1];
  if (/^(?:#|var\(|\/|@|--|data-|lg:hidden$)/.test(lit) && !/^(?:lg:hidden)$/.test(lit)) continue;
  for (const tok of lit.split(/\s+/)) if (/^(?:[a-z-]+:)*(?:max-|md:|lg:|pt-|pb-|text-|mx-|bg-|overflow-|rounded-|hidden|bg-)/.test(tok) || tok === "hidden") classes.add(tok);
}
// drop non-class words that happen to match (object keys are unquoted; these are the quoted literals that are not classes)
for (const bad of ["text-first", "image-first", "text-left_", "bg-[position:var(--blk-bg-pos)]x"]) classes.delete(bad);
const cssDir = path.join(dist, "static"); // Turbopack emits CSS under static/chunks
const css = (readdirSync(cssDir, { recursive: true }) as string[]).filter((f) => f.endsWith(".css")).map((f) => readFileSync(path.join(cssDir, f), "utf8")).join(" ");
const esc = (c: string) => c.replace(/[^a-zA-Z0-9_-]/g, (ch) => "\\" + ch); // CSS identifier escaping as Tailwind emits it
const missing = [...classes].filter((c) => !css.includes("." + esc(c)));
console.log(`checked ${classes.size} literal classes against ${cssDir}`);
if (missing.length) { console.error("MISSING from compiled CSS:\n" + missing.join("\n")); process.exit(1); }
console.log("all present");
