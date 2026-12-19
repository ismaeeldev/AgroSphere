// Payment coverage inventory (anti-omission). Read-only: scans the repo, writes docs/PAYMENT-INVENTORY.{json,md}.
// Usage: npx tsx scripts/payments/payment-inventory.mts [--fail-on-uncovered]
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";

const ROOT = process.cwd();
const SCAN_DIRS = ["app", "lib", "components", "hooks", "context", "constants", "prisma", "scripts"];
const SCAN_FILES = ["proxy.ts", "instrumentation.ts"];
const SKIP = new Set(["node_modules", ".next", ".next-h", ".git", "dist", "coverage", "_gallery", "%5Fgallery"]);
const MONEY =
  /stripe|refund|payout|dispute|paymentintent|payment_intent|checkout|subscription|invoice|credit.?note|discount|redemption|\bprice|\btotal\b|amount|cents|minor.?unit|\bfee\b|\btax\b|currency|\bplan\b|billing|dunning|\btrial\b|take.?rate|reserve|record-?payment|off.?platform/i;

function walk(dir: string, out: string[] = []): string[] {
  let names: string[];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    if (SKIP.has(n)) continue;
    const p = join(dir, n);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts|cts|js|cjs|mjs|sql|prisma)$/.test(n)) out.push(p);
  }
  return out;
}
const rel = (p: string) => relative(ROOT, p).split(sep).join("/");
const read = (p: string) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };

const files = [...SCAN_DIRS.flatMap((d) => walk(join(ROOT, d))), ...SCAN_FILES.map((f) => join(ROOT, f))]
  .filter((p) => { try { return statSync(p).isFile(); } catch { return false; } });
const tests = walk(join(ROOT, "tests")).map(rel);
const liveScripts = files.map(rel).filter((f) => f.startsWith("scripts/") && /(live|audit|verify|smoke|seed)/i.test(f));
const testCorpus = tests.map((t) => ({ t, src: read(join(ROOT, t)) }));
const liveCorpus = liveScripts.map((t) => ({ t, src: read(join(ROOT, t)) }));

type Kind = "route" | "server-action" | "inngest-job" | "stripe-handler" | "email/pdf" | "ui" | "schema/migration" | "script" | "logic" | "page";
function classify(f: string, src: string): Kind {
  if (/^app\/api\/.+\/route\.ts$/.test(f)) return "route";
  if (/^lib\/inngest\/functions\//.test(f)) return "inngest-job";
  if (/^lib\/stripe\/handlers\//.test(f)) return "stripe-handler";
  if (/^prisma\//.test(f)) return "schema/migration";
  if (/^scripts\//.test(f)) return "script";
  if (/^app\/.*page\.tsx$/.test(f)) return "page";
  if (/^components\//.test(f)) return "ui";
  if (/pdf|email|notification|template/i.test(f)) return "email/pdf";
  if (/^["']use server["']/m.test(src.slice(0, 200))) return "server-action";
  return "logic";
}

interface Row { file: string; kind: Kind; moneyHits: number; tests: string[]; live: string[]; uncovered: boolean; }
const rows: Row[] = [];
for (const p of files) {
  const f = rel(p);
  if (f === "scripts/payments/payment-inventory.mts") continue;
  const src = read(p);
  const hits = (src.match(new RegExp(MONEY.source, "gi")) ?? []).length;
  if (!hits && !MONEY.test(f)) continue;
  const base = basename(f).replace(/\.(tsx?|mts|cts|js|cjs|mjs)$/, "");
  const key = f.replace(/\.(tsx?|mts|cts|js|cjs|mjs)$/, "").replace(/^(app|lib|components)\//, "");
  const needle = (s: string) => s.includes(key) || (base.length > 5 && new RegExp(`['"/]${base}['"]`).test(s));
  const t = testCorpus.filter((x) => needle(x.src) || x.t.includes(base)).map((x) => x.t);
  const l = liveCorpus.filter((x) => x.t !== f && needle(x.src)).map((x) => x.t);
  const needsTest = ["route", "server-action", "inngest-job", "stripe-handler", "logic", "email/pdf"].includes(classify(f, src)) && hits >= 3;
  rows.push({ file: f, kind: classify(f, src), moneyHits: hits, tests: t.slice(0, 6), live: l.slice(0, 4), uncovered: needsTest && t.length === 0 && l.length === 0 });
}

// Extra enumerations
const events = new Set<string>();
for (const p of walk(join(ROOT, "lib/stripe"))) for (const m of read(p).matchAll(/["'`]((?:checkout\.session|charge|payment_intent|invoice|customer\.subscription|account|payout|refund|charge\.dispute)\.[a-z_.]+)["'`]/g)) events.add(m[1]);
const schema = read(join(ROOT, "prisma/schema.prisma"));
const moneyModels = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].filter((m) => /minor|cents|amount|total|price|stripe|fee|tax|refund|payout/i.test(m[2] ?? "")).map((m) => m[1]);
const envVars = [...new Set([...read(join(ROOT, ".env.example")).matchAll(/^#?\s*([A-Z][A-Z0-9_]{3,})=/gm)].map((m) => m[1]!))].filter((v) => /STRIPE|BILLING|PAYMENT|TRIAL|PLAN|REFUND|MFA|TAKE|FEE|RESEND|EMAIL/.test(v));
const emails = walk(join(ROOT, "email-render-out")).concat([]).map(rel);
try { for (const n of readdirSync(join(ROOT, "..", "email-render-out"))) emails.push(`../email-render-out/${n}`); } catch { /* optional */ }

const uncovered = rows.filter((r) => r.uncovered);
const byKind: Record<string, number> = {};
for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
writeFileSync(join(ROOT, "docs/PAYMENT-INVENTORY.json"), JSON.stringify({ generated: new Date().toISOString(), counts: byKind, stripeEvents: [...events].sort(), moneyModels, envVars, emails, rows }, null, 1));
const md = [
  `# Payment inventory (generated ${new Date().toISOString()})`,
  `Files with money terms: ${rows.length}; uncovered (no test/live reference, >=3 money hits, executable kind): **${uncovered.length}**`,
  `Counts by kind: ${JSON.stringify(byKind)}`,
  `Stripe event/object literals referenced in lib/stripe: ${[...events].sort().join(", ")}`,
  `Models with money-ish fields: ${moneyModels.join(", ")}`,
  `Money env vars: ${envVars.join(", ")}`,
  ``,
  `## UNCOVERED`,
  ...uncovered.sort((a, b) => b.moneyHits - a.moneyHits).map((r) => `- [${r.kind}] ${r.file} (money hits ${r.moneyHits})`),
  ``,
  `## ALL (file | kind | hits | tests | live)`,
  ...rows.sort((a, b) => a.file.localeCompare(b.file)).map((r) => `- ${r.file} | ${r.kind} | ${r.moneyHits} | ${r.tests.join(", ") || "-"} | ${r.live.join(", ") || "-"}`),
].join("\n");
writeFileSync(join(ROOT, "docs/PAYMENT-INVENTORY.md"), md);
console.log(`inventory: ${rows.length} money files, ${uncovered.length} uncovered. kinds=${JSON.stringify(byKind)}`);
if (process.argv.includes("--fail-on-uncovered") && uncovered.length) process.exit(1);
