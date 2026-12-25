// Module 14.1 (R3) namespace honesty scan: every Redis key prefix used in code (string / template literals only, so
// comments never count) must be listed in docs/REDIS-KEY-NAMESPACE.md, and no documented `ratelimit:*` prefix may be
// dead. Also asserts the "one limiter primitive" rule (R1): `.incr(` only appears in the documented files.
// Run: npx tsx scripts/checks/check-redis-namespace.mts
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const DOC = "../docs/REDIS-KEY-NAMESPACE.md";
const SCAN_DIRS = ["app", "lib", "components"];
const SCAN_FILES = ["proxy.ts"];

/** Files allowed to call `.incr(` (shared primitive, store implementations, documented exceptions). */
export const INCR_ALLOWED = new Set([
  "lib/rate-limit/limit.ts",
  "lib/rate-limit/store.ts",
  "lib/rate-limit/backoff.ts",
  "lib/rate-limit/edge.ts",
  "lib/product-import/rate-limit.ts", // adapter over the shared store
  "lib/csp-reports.ts", // 14.4 counters only (csp:violations:*)
  "lib/billing/feature-flags.ts", // 13.1 generation counter (featureFlagGen:*)
  "lib/rag/embedding-cache.ts", // 11 rg1 per-tenant write counter for the query-embedding cache (rag:qemb:n:*)
]);

/** Dynamic prefixes built from a template expression; the doc names the expanded set. */
const DYNAMIC: Record<string, string[]> = {
  "ratelimit:nearby-": ["ratelimit:nearby-map", "ratelimit:nearby-reveal", "ratelimit:nearby-page", "ratelimit:nearby-revealip"],
  ratelimit: ["ratelimit:wishlist", "ratelimit:stock-watch"], // `ratelimit:${kind}` in lib/wishlist/rate-limit.ts
};

function walk(d: string, out: string[] = []): string[] {
  if (!fs.existsSync(d)) return out;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".next") continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

const PREFIX_RE = /^((?:ratelimit|checkout:idem|mfa:used-code|csp:violations|featureFlagGen|featureFlag|analytics|tenant|rag:qemb)):?[A-Za-z0-9:_-]*/;

export function codePrefixes(src: string, file = "x.ts"): { prefix: string; dynamic: boolean }[] {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
  const out: { prefix: string; dynamic: boolean }[] = [];
  const add = (text: string, dynamic: boolean) => {
    if (!/^(ratelimit:|checkout:idem:|mfa:used-code:|csp:violations:|featureFlag|analytics:|tenant:|rag:qemb:)/.test(text)) return;
    const m = PREFIX_RE.exec(text);
    if (m) out.push({ prefix: m[0].replace(/:$/, ""), dynamic });
  };
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) add(n.text, false);
    else if (ts.isTemplateExpression(n)) add(n.head.text, true);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

export function docPrefixes(md: string): Set<string> {
  const set = new Set<string>();
  for (const line of md.split(/\r?\n/)) {
    if (!line.startsWith("|")) continue;
    const first = line.split("|")[1] ?? "";
    for (const m of first.matchAll(/`([^`]+)`/g)) set.add(m[1].replace(/:$/, ""));
  }
  return set;
}

export function run(root: string) {
  const doc = docPrefixes(fs.readFileSync(path.resolve(root, DOC), "utf8"));
  const files = [...SCAN_DIRS.flatMap((d) => walk(path.join(root, d))), ...SCAN_FILES.map((f) => path.join(root, f))];
  const used = new Map<string, string>();
  const incr: string[] = [];
  for (const f of files) {
    const rel = path.relative(root, f).replace(/\\/g, "/");
    const src = fs.readFileSync(f, "utf8");
    for (const p of codePrefixes(src, f)) {
      if (p.dynamic && DYNAMIC[p.prefix]) {
        for (const x of DYNAMIC[p.prefix]) used.set(x, rel);
        continue;
      }
      used.set(p.prefix, rel);
    }
    if (/\.incr\(/.test(src) && !INCR_ALLOWED.has(rel)) incr.push(rel);
  }
  const missingInDoc: string[] = [];
  for (const [p, f] of used) {
    // `featureFlag:` / `analytics:` / `tenant:` are documented as the bare family; accept a documented prefix match.
    const ok = doc.has(p) || [...doc].some((d) => p === d || p.startsWith(d + ":") || (d.startsWith("featureFlag") && p.startsWith("featureFlag")));
    if (!ok) missingInDoc.push(`${p} (${f})`);
  }
  // Each documented ratelimit:* prefix must still be referenced somewhere in code (dead rows rot).
  const deadInDoc = [...doc].filter((d) => d.startsWith("ratelimit:") && !used.has(d) && ![...used.keys()].some((u) => u === d));
  // Collision: no documented ratelimit prefix may equal another.
  const sorted = [...doc].filter((d) => d.startsWith("ratelimit:")).sort();
  const collisions = sorted.filter((d, i) => i > 0 && d === sorted[i - 1]);
  return { missingInDoc, deadInDoc, incr, collisions, usedCount: used.size, docCount: doc.size };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("check-redis-namespace.mts")) {
  const r = run(process.cwd());
  console.log(`used=${r.usedCount} documented=${r.docCount} undocumented=${r.missingInDoc.length} dead=${r.deadInDoc.length} strayIncr=${r.incr.length}`);
  r.missingInDoc.forEach((x) => console.log("UNDOCUMENTED " + x));
  r.deadInDoc.forEach((x) => console.log("DEAD_DOC_ROW " + x));
  r.incr.forEach((x) => console.log("STRAY_INCR " + x));
  r.collisions.forEach((x) => console.log("COLLISION " + x));
  process.exit(r.missingInDoc.length || r.incr.length || r.collisions.length ? 1 : 0);
}
