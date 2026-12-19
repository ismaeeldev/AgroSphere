// Per-route client JS size for the tenant dashboard, from the PRODUCTION build output (.next), without running a build or a server.
// For every app route under /(dashboard)/dashboard it unions the client chunks the route's client-reference manifest lists (root layout +
// dashboard layout + page + the client components they reference) and sums raw and gzip bytes. Chunks shared by all routes are shown once as
// "shared". Run: npx tsx scripts/checks/bundle-report.mts [budgetKbGzip=300]
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const appDir = path.join(root, ".next/server/app/(dashboard)/dashboard");
const budget = Number(process.argv[2] ?? 300) * 1024;
const sizeCache = new Map<string, { raw: number; gz: number }>();
const size = (rel: string) => {
  let v = sizeCache.get(rel);
  if (!v) {
    const f = path.join(root, ".next", rel.replace(/^\/_next\//, ""));
    if (!existsSync(f)) v = { raw: 0, gz: 0 };
    else {
      const buf = readFileSync(f);
      v = { raw: buf.length, gz: gzipSync(buf).length };
    }
    sizeCache.set(rel, v);
  }
  return v;
};

function walk(dir: string, out: string[]) {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n === "page_client-reference-manifest.js") out.push(p);
  }
}
const files: string[] = [];
walk(appDir, files);
const rows: { route: string; chunks: Set<string> }[] = [];
for (const f of files) {
  const txt = readFileSync(f, "utf8");
  const m = /__RSC_MANIFEST\["([^"]+)"\]\s*=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(txt);
  if (!m) continue;
  const mf = JSON.parse(m[2]) as { clientModules: Record<string, { chunks: string[] }>; entryJSFiles?: Record<string, string[]> };
  const chunks = new Set<string>();
  for (const mod of Object.values(mf.clientModules)) for (const c of mod.chunks) if (c.endsWith(".js")) chunks.add(c.replace(/^\/_next\//, ""));
  for (const list of Object.values(mf.entryJSFiles ?? {})) for (const c of list) chunks.add(c);
  rows.push({ route: m[1].replace("/(dashboard)", "").replace(/\/page$/, "") || "/", chunks });
}
const shared = rows.length ? new Set([...rows[0].chunks].filter((c) => rows.every((r) => r.chunks.has(c)))) : new Set<string>();
const sum = (cs: Iterable<string>) => [...cs].reduce((a, c) => ({ raw: a.raw + size(c).raw, gz: a.gz + size(c).gz }), { raw: 0, gz: 0 });
const sh = sum(shared);
console.log(`shared by every dashboard route: ${shared.size} chunks, ${(sh.raw / 1024).toFixed(0)} kB raw, ${(sh.gz / 1024).toFixed(0)} kB gzip`);
const out = rows
  .map((r) => ({ route: r.route, own: sum([...r.chunks].filter((c) => !shared.has(c))), total: sum(r.chunks) }))
  .sort((a, b) => b.total.gz - a.total.gz);
console.log("route | route-only kB gz | total kB gz (shared + own) | over budget");
for (const r of out) console.log(`${r.route} | ${(r.own.gz / 1024).toFixed(0)} | ${(r.total.gz / 1024).toFixed(0)} | ${r.total.gz > budget ? "OVER " + (budget / 1024).toFixed(0) + " kB" : ""}`);
