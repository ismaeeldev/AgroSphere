// Module 15.5 - post-deploy smoke test: the 4 interfaces + (opt-in) the 3 synthetic checks, against a live deployment.
//   npx tsx scripts/ops/smoke-test.mts agrosphere.com [--tenant demo] [--login] [--synthetic] [--staging]
//     --login      also logs in as the published demo owner + demo customer (demo tenant only; never real accounts)
//     --synthetic  runs the checkout/chat/diagnose probes ONCE (chat + diagnose make real, tiny AI vendor calls: opt-in)
//     --staging    staging mode: no HSTS enforcement; the staging banner MUST be present on all 4 interfaces, robots disallow-all, sitemap empty; default tenant stg-standard
//   Local dry run:  npx tsx scripts/ops/smoke-test.mts localhost:3000 --http --staging   (needs a running server; not started by this script)
// The super-admin login is page-render only here: a real platform_owner login needs MFA and is an operator step (see the checklist).
import { DEMO_CUSTOMER_EMAIL, DEMO_OWNER_EMAIL, DEMO_PASSWORD } from "../../lib/demo/constants";
import { runSmoke, targetsForDomain } from "../../lib/deploy/smoke";

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--"));
if (!root) {
  console.error("usage: smoke-test.mts <root-domain> [--tenant demo] [--login] [--synthetic] [--staging] [--http]");
  process.exit(2);
}
const production = !args.includes("--staging");
const tenant = args.includes("--tenant") ? args[args.indexOf("--tenant") + 1] : production ? "demo" : "stg-standard";
const scheme = args.includes("--http") ? "http" : "https";
const targets = targetsForDomain(root, tenant, scheme);

const results = await runSmoke(targets, fetch, {
  production,
  staging: !production,
  demoLogin: args.includes("--login") ? { email: DEMO_OWNER_EMAIL, password: DEMO_PASSWORD, customerEmail: DEMO_CUSTOMER_EMAIL } : undefined,
});
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.interface.padEnd(11)} ${r.id.padEnd(22)} ${r.detail}`);
let failed = results.filter((r) => !r.ok).length;

if (args.includes("--synthetic")) {
  const { makeRealProbes, syntheticConfig } = await import("../../lib/observability/synthetic");
  const cfg = syntheticConfig({ ...process.env, SYNTHETIC_BASE_URL: targets.tenant, SYNTHETIC_TENANT_SUBDOMAIN: tenant, NODE_ENV: production ? "production" : process.env.NODE_ENV } as Record<string, string | undefined>);
  const probes = makeRealProbes(cfg);
  for (const k of ["checkout", "chat", "diagnose"] as const) {
    const p = await probes[k]();
    const ok = p.outcome === "pass";
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"}  synthetic   ${k.padEnd(22)} ${p.outcome} (${p.latencyMs} ms) ${p.detail}`);
  }
}
console.log(failed ? `\n${failed} check(s) failed.` : "\nSmoke test passed.");
process.exit(failed ? 1 : 0);
