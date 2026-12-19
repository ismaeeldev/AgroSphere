// Module 15.2 - verifies wildcard DNS + SSL for a domain. Read-only (DNS lookups, a TLS handshake, HTTPS GETs). Run it AFTER
// the domain is attached to the Vercel project:
//   npx tsx scripts/checks/verify-wildcard-domain.mts agrosphere.com [--tenant demo]
// Exit 1 if any check fails (warnings do not fail).
import { realDomainDeps, verifyWildcardDomain } from "../../lib/deploy/domain-check";

const args = process.argv.slice(2);
const domain = args.find((a) => !a.startsWith("--"));
if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
  console.error("usage: verify-wildcard-domain.mts <apex-domain> [--tenant <subdomain>]");
  process.exit(2);
}
const tenant = args.includes("--tenant") ? args[args.indexOf("--tenant") + 1] : "demo";
const checks = await verifyWildcardDomain(domain, realDomainDeps(), { tenantSubdomain: tenant });
for (const c of checks) console.log(`${c.status.toUpperCase().padEnd(5)} ${c.id.padEnd(17)} ${c.detail}`);
const failed = checks.filter((c) => c.status === "fail").length;
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
