// Regression gate for marketing layout shift. Needs the prod server (default http://localhost:3300).
// Usage: npm run check:marketing-cls [-- baseUrl]. Runs scripts/marketing/marketing-cls.cjs and fails when any page/width has
// load, scroll, interaction or resize shift > 0.001.
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const out = path.join(os.tmpdir(), `mk-cls-${Date.now()}.json`);
const extra = process.argv[2] && !process.argv[2].startsWith("--") ? [process.argv[2]] : [];
const r = spawnSync(process.execPath, [path.join(__dirname, "..", "marketing", "marketing-cls.cjs"), ...extra, "--out", out], { stdio: "inherit" });
if (!fs.existsSync(out)) { console.error("probe produced no output (server down?)"); process.exit(2); }
const T = 0.001;
const rows = JSON.parse(fs.readFileSync(out, "utf8"));
const bad = [];
for (const x of rows) {
  const issues = [];
  if (x.load > T) issues.push(`load ${x.load}`);
  if (x.scroll > T) issues.push(`scroll ${x.scroll}`);
  if ((x.resize || 0) > T) issues.push(`resize ${x.resize}`);
  for (const i of x.interactions || []) if (i.shift > T) issues.push(`"${i.label}" ${i.shift}`);
  if (issues.length) bad.push(`${x.width} ${x.path}: ${issues.join("; ")}`);
}
fs.rmSync(out, { force: true });
if (bad.length) { console.error("\nCLS regressions:\n" + bad.join("\n")); process.exit(1); }
console.log(`\nmarketing CLS ok (${rows.length} runs, threshold ${T})`);
