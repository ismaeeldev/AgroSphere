// Regression gate for storefront layout shift (light + very-dark tenant). Needs the prod server on :3300.
// Usage: npm run check:storefront-cls [-- --tenants sflite,sfdark --widths 1440,390 --only /,/products]
// Runs scripts/storefront/storefront-cls.cjs per tenant and fails when any load/scroll/interaction/resize shift exceeds 0.001.
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const tenants = arg("--tenants", "sflite,sfdark").split(",");
const widths = arg("--widths", "1440,1024,768,390,320");
const only = arg("--only", "/,/products,/login,/bundles,/precision-dose,/diagnose,/cart,/returns,/policies/privacy");
const T = 0.001;
const bad = [];
let runs = 0;
for (const t of tenants) {
  const out = path.join(os.tmpdir(), `sf-cls-${t}-${Date.now()}.json`);
  const args = [path.join(__dirname, "..", "storefront", "storefront-cls.cjs"), `http://${t}.localhost:3300`, "--widths", widths, "--out", out, ...(only ? ["--only", only] : [])];
  spawnSync(process.execPath, args, { stdio: "inherit" });
  if (!fs.existsSync(out)) { console.error(`probe produced no output for ${t} (server down?)`); process.exit(2); }
  for (const x of JSON.parse(fs.readFileSync(out, "utf8"))) {
    runs++;
    const issues = [];
    if ((x.errors || []).length) issues.push(`errors ${x.errors[0]}`);
    if (x.load > T) issues.push(`load ${x.load}`);
    if (x.scroll > T) issues.push(`scroll ${x.scroll}`);
    if ((x.resize || 0) > T) issues.push(`resize ${x.resize}`);
    for (const i of x.interactions || []) if (i.shift > T) issues.push(`"${i.label}" ${i.shift}`);
    if (issues.length) bad.push(`${t} ${x.width} ${x.path}: ${issues.join("; ")}`);
  }
  fs.rmSync(out, { force: true });
}
if (bad.length) { console.error("\nStorefront CLS regressions:\n" + bad.join("\n")); process.exit(1); }
console.log(`\nstorefront CLS ok (${runs} runs, threshold ${T})`);
