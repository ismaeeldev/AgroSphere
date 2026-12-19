// F-1685 / F-1686 guard: the CI workflow exists, runs the required gates, and `npm test` is wired to the fast runner.
// Run: npx tsx tests/infra-ops/fr-f1685-ci-pipeline.test.mts
import { existsSync, readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("workflow file exists", existsSync(".github/workflows/ci.yml"));
const wf = existsSync(".github/workflows/ci.yml") ? readFileSync(".github/workflows/ci.yml", "utf8") : "";
for (const [label, needle] of [
  ["runs on pull requests", "pull_request"],
  ["type check", "npm run check:types"],
  ["lint", "npm run lint:app"],
  ["route wrapping", "npm run check:routes"],
  ["route guards", "scripts/checks/check-route-guards.mts"],
  ["dashboard coverage", "npm run check:dashboard"],
  ["accessibility rules", "npm run check:a11y"],
  ["secrets scan", "npm run check:secrets"],
  ["fast tests", "npm test"],
] as const) check(`CI step: ${label}`, wf.includes(needle));
check("CI needs no repository secrets", !/secrets\./.test(wf));

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
check("package.json has a `test` script", pkg.scripts.test === "tsx scripts/run-fast-tests.mts");
check("package.json has check:types and lint:app", !!pkg.scripts["check:types"] && !!pkg.scripts["lint:app"]);

const runner = readFileSync("scripts/run-fast-tests.mts", "utf8");
check("runner picks up every tests/**/fr-*.test.mts", /fr-\.\+\\.test\\.mts/.test(runner));
check("runner exits non-zero on any failure", /process\.exit\(1\)/.test(runner));
check("runner excludes database suites (-db.test.mts files are filtered out)", /!\/-db\\\.test\\\.mts\$\/\.test\(f\)/.test(runner));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
