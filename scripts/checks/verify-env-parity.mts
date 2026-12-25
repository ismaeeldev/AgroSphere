// Module 15.1/15.3 - environment parity verification. NEVER prints a value: only variable NAMES and fixed-vocabulary reasons.
//
//   npx tsx scripts/checks/verify-env-parity.mts --check-example
//       Static: every variable the source reads (process.env.X / env.X) and every variable in the spec is declared in .env.example.
//   npx tsx scripts/checks/verify-env-parity.mts --production <file> [--staging <file>] [--local <file>]
//       Evaluates each env file (e.g. from `vercel env pull --environment=production .env.production.pulled`) against the
//       per-environment rules, and fails if any secret is identical across environments.
//
// Exit code 1 on any failure. Pulled env files contain secrets: keep them OUTSIDE the repo and delete them afterwards.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { ENV_SPEC, RUNTIME_PROVIDED, compareDistinct, evaluateEnv, parseEnvText, parseExampleNames, summarize, type EnvName, type Finding } from "../../lib/deploy/env-spec";

const root = path.resolve(import.meta.dirname, "..", "..");
const args = process.argv.slice(2);
const flag = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (["node_modules", ".next", ".git", "public"].includes(e)) continue;
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts)$/.test(e)) out.push(p);
  }
  return out;
}

function sourceEnvNames(): Set<string> {
  const names = new Set<string>();
  for (const dir of ["app", "lib", "components", "scripts"]) {
    const d = path.join(root, dir);
    if (!existsSync(d)) continue;
    for (const f of walk(d)) {
      // One-off QA/audit/operator scripts read ad-hoc variables that are not deployment configuration.
      if (dir === "scripts" && /\/scripts\/(?:_|(?:audit|commerce|dash|qa|superadmin|reset-platform-owner))/.test(f.replace(/\\/g, "/"))) continue;
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/\b(?:process\.)?env(?:\.|\[")([A-Z][A-Z0-9_]{3,})/g)) names.add(m[1]);
    }
  }
  for (const f of ["proxy.ts", "instrumentation.ts", "next.config.ts", "prisma7.config.ts"]) {
    const p = path.join(root, f);
    if (existsSync(p)) for (const m of readFileSync(p, "utf8").matchAll(/\b(?:process\.)?env(?:\.|\[")([A-Z][A-Z0-9_]{3,})/g)) names.add(m[1]);
  }
  return names;
}

function printFindings(findings: Finding[]) {
  for (const f of findings.filter((x) => x.severity !== "pass")) console.log(`${f.severity === "fail" ? "FAIL" : "WARN"}  [${f.env}] ${f.name}: ${f.reason}`);
}

let failed = false;
if (args.includes("--check-example")) {
  const example = parseExampleNames(readFileSync(path.join(root, ".env.example"), "utf8"));
  const specNames = new Set(ENV_SPEC.map((s) => s.name));
  const fromSource = sourceEnvNames();
  const missingFromExample = [...new Set([...specNames, ...fromSource])].filter((n) => !example.has(n) && !RUNTIME_PROVIDED.has(n)).sort();
  const unknownInSpec = [...fromSource].filter((n) => !specNames.has(n) && !RUNTIME_PROVIDED.has(n)).sort();
  console.log(`.env.example declares ${example.size} names; source reads ${fromSource.size}; spec covers ${specNames.size}.`);
  if (missingFromExample.length) { failed = true; console.log("FAIL  missing from .env.example: " + missingFromExample.join(", ")); }
  if (unknownInSpec.length) { failed = true; console.log("FAIL  read by source but absent from ENV_SPEC (add a rule): " + unknownInSpec.join(", ")); }
  if (!failed) console.log("PASS  .env.example is complete and every source variable has a parity rule.");
}

const envFiles: [EnvName, string | undefined][] = [["production", flag("--production")], ["staging", flag("--staging")], ["local", flag("--local")]];
const loaded: Partial<Record<EnvName, Record<string, string>>> = {};
for (const [env, file] of envFiles) {
  if (!file) continue;
  if (!existsSync(file)) { console.log(`FAIL  ${env}: file not found`); failed = true; continue; }
  loaded[env] = parseEnvText(readFileSync(file, "utf8"));
  const findings = evaluateEnv(env, loaded[env]!);
  const s = summarize(findings);
  console.log(`${env}: ${s.pass} ok, ${s.fail} failing, ${s.warn} warnings`);
  printFindings(findings);
  if (s.fail) failed = true;
}
if (loaded.production) {
  for (const env of ["staging", "local"] as const) {
    if (!loaded[env]) continue;
    const d = compareDistinct(loaded.production, loaded[env]!, env);
    printFindings(d);
    if (d.length) failed = true;
    else console.log(`PASS  no secret is shared between ${env} and production`);
  }
}
if (!args.includes("--check-example") && !envFiles.some(([, f]) => f)) console.log("Nothing to do: pass --check-example and/or --production/--staging/--local <file>.");
process.exit(failed ? 1 : 0);
