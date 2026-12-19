// F-1686 / F-1685: the one-command, database-free, secret-free test run used locally (`npm test`) and by CI.
// It runs every `tests/**/fr-*.test.mts` regression test plus the fast pure suites listed below, one process each, and exits non-zero if
// ANY fails. Database / Stripe / browser suites are NOT here on purpose (they need secrets and a live service): see docs/CI.md.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

// Plain scripts (they print "ok"/"FAIL" and set the exit code).
// Files ending in -db.test.mts need a live database and are deliberately NOT run here.
function walkTests(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkTests(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
}
// Tests live in tests/<area>/ folders (see tests/README.md); the selection is by file NAME so moving a test between areas never changes what runs.
const scripts = walkTests("tests").filter((f) => /\/fr-.+\.test\.mts$/.test(f) && !/-db\.test\.mts$/.test(f)).sort();

// node:test suites that are known to need no database, network or secrets.
const nodeTests = [
  "tests/byok/core.test.mts",
  "tests/byok/llm.test.mts",
  "tests/byok/extra.test.mts",
  "tests/byok/static.test.mts",
  "tests/audit/audit-r-backup-retry.test.mts",
  "tests/audit/audit-r-sd306-stream-failure.test.mts",
  "tests/cms/cms-page-coverage.test.mts",
  "tests/cms/cms-edit-mode-safety.test.mts",
];

const jobs = [
  ...scripts.map((file) => ({ file, args: ["--import", "tsx", file] })),
  ...nodeTests.map((file) => ({ file, args: ["--import", "tsx", "--test", "--test-force-exit", file] })),
];

const failed: string[] = [];
for (const job of jobs) {
  const started = Date.now();
  const r = spawnSync(process.execPath, job.args, { encoding: "utf8", env: { ...process.env, NODE_ENV: "test" }, timeout: 180_000 });
  const ok = r.status === 0;
  console.log(`${ok ? "PASS" : "FAIL"}  ${job.file}  (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  if (!ok) {
    failed.push(job.file);
    console.log((r.stdout ?? "").split("\n").slice(-25).join("\n"));
    console.log((r.stderr ?? "").split("\n").slice(-15).join("\n"));
  }
}
console.log(`\n${jobs.length - failed.length}/${jobs.length} test files passed`);
if (failed.length) {
  console.log(`FAILED: ${failed.join(", ")}`);
  process.exit(1);
}
