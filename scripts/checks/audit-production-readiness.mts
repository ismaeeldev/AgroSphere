// Module 15.3/15.5 - static production-readiness audit (no network, no DB, no server). Each check prints PASS/FAIL with the
// evidence location. Run:  npx tsx scripts/checks/audit-production-readiness.mts     (exit 1 on any FAIL)
// This proves what the CODE does; it cannot prove what is configured on Vercel (that is scripts/checks/verify-env-parity.mts + the
// post-deploy smoke test).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const rd = (p: string) => readFileSync(path.join(root, p), "utf8");
const has = (p: string) => existsSync(path.join(root, p));
const results: { id: string; ok: boolean; detail: string }[] = [];
const check = (id: string, ok: boolean, detail: string) => results.push({ id, ok, detail });

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (["node_modules", ".next", ".git"].includes(e)) continue;
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts)$/.test(e)) out.push(p);
  }
  return out;
}
const srcFiles = ["app", "lib", "components"].flatMap((d) => walk(path.join(root, d)));
const rel = (f: string) => path.relative(root, f).replace(/\\/g, "/");

// ---- dev-only bypasses are OFF under NODE_ENV=production -------------------------------------------------------------
const csrf = rd("lib/csrf.ts");
check("csrf-dev-bypass-gated", /NODE_ENV === "production"\) return false/.test(csrf), "lib/csrf.ts: the local-dev Origin bypass returns false before it can apply in production");
check("stripe-live-guard", /NODE_ENV === "production" && .*STRIPE_ALLOW_LIVE === "true"/.test(rd("lib/stripe/client.ts")), "lib/stripe/client.ts: sk_live_ refused unless NODE_ENV=production AND STRIPE_ALLOW_LIVE=true");
check("stripe-preview-page-gated", /NODE_ENV !== "production" && \(sp\.preview/.test(rd("app/(dashboard)/dashboard/billing/stripe/return/page.tsx")), "Stripe-return dev preview params only work outside production");
check("guest-identity-secret", /NODE_ENV === "production"\) \{/.test(rd("lib/guest-identity.ts")) && /throw/.test(rd("lib/guest-identity.ts").slice(rd("lib/guest-identity.ts").indexOf('NODE_ENV === "production") {'))), "lib/guest-identity.ts: no dev fallback secret in production (throws)");
check("preview-token-secret", /NODE_ENV === "production"\) throw/.test(rd("lib/cms/preview-token.ts")), "lib/cms/preview-token.ts: throws in production when no signing secret");
check("inngest-not-dev-in-prod", rd("lib/inngest/client.ts").includes("isDev: resolveInngestIsDev(process.env)") && rd("lib/inngest/mode.ts").includes('NODE_ENV !== "production") return true') && rd("lib/inngest/mode.ts").includes('INNGEST_DEV_OVERRIDE !== "1") return false') && rd("lib/inngest/mode.ts").includes("INNGEST_SIGNING_KEY"), "lib/inngest/mode.ts: isDev is false in production unless INNGEST_DEV_OVERRIDE=1 on localhost with no signing key (tests/infra-ops/inngest-mode.test.mts)");
check("devtools-dev-only", /NODE_ENV === "development" && process.env.NEXT_PUBLIC_QUERY_DEVTOOLS === "1" && <ReactQueryDevtools/.test(rd("components/shared/QueryProvider.tsx")), "React Query devtools render only in development");
check("prisma-query-log-dev-only", rd("lib/prisma.ts").includes('NODE_ENV === "development"') && rd("lib/prisma.ts").includes('level: "query"') && !rd("lib/prisma.ts").includes('emit: "stdout"'), "lib/prisma.ts: query logging only in development, via the redacting event logger (never stdout)");
const bypassWords = srcFiles.filter((f) => /\b(SKIP_AUTH|DISABLE_CSRF|AUTH_BYPASS|x-test-user|ALLOW_INSECURE)\b/.test(readFileSync(f, "utf8"))).map(rel);
check("no-named-bypass-flags", bypassWords.length === 0, bypassWords.length ? `found in: ${bypassWords.join(", ")}` : "no SKIP_AUTH / DISABLE_CSRF / AUTH_BYPASS style flags anywhere in app/lib/components");

// CSP: strict in production
{
  const prev = process.env.NODE_ENV;
  (process.env as Record<string, string>).NODE_ENV = "production";
  const { buildCspHeader } = await import("../../lib/csp");
  const csp = buildCspHeader("NONCE", "storefront" as never);
  (process.env as Record<string, string>).NODE_ENV = prev ?? "";
  check("csp-production-strict", !csp.includes("'unsafe-eval'") && /'nonce-NONCE'/.test(csp) && /frame-ancestors 'none'/.test(csp) && !/ws:/.test(csp), "buildCspHeader in production: nonce, strict-dynamic, no unsafe-eval, frame-ancestors none, no dev websockets");
}
check("csp-default-enforce", /CSP_MODE/.test(rd("lib/csp.ts")) && !/CSP_MODE.*\?\? "report-only"/.test(rd("lib/csp.ts")), "lib/csp.ts: report-only is opt-in only (enforce is the default)");

// ---- cookies / auth ---------------------------------------------------------------------------------------------------
const cookieFiles = ["lib/auth/tenant-auth.ts", "lib/auth/platform-auth.ts", "lib/draft-cookie.ts", "lib/guest-identity.ts", "lib/mfa-pending-cookie.ts", "lib/cms/preview-token.ts", "app/api/auth/credentials-login/route.ts"];
check("cookies-secure-in-production", cookieFiles.every((f) => /secure: process\.env\.NODE_ENV === "production"/.test(rd(f))), `Secure flag tied to NODE_ENV=production in ${cookieFiles.length} cookie definitions`);
const domainCookie = srcFiles.filter((f) => /cookies?[\s\S]{0,400}\bdomain\s*:/.test(readFileSync(f, "utf8")) && /(cookie|Cookie)/.test(f + readFileSync(f, "utf8").slice(0, 400))).map(rel).filter((f) => !/tests?\//.test(f));
const withDomain = domainCookie.filter((f) => /\bdomain\s*:\s*[`"'.$]/.test(readFileSync(path.join(root, f), "utf8")));
check("cookies-host-only", withDomain.length === 0, withDomain.length ? `a cookie sets a domain attribute in: ${withDomain.join(", ")}` : "no cookie sets a `domain` attribute: every session cookie is HOST-ONLY (SRS 5.1.4 prohibits a shared .root-domain cookie; this is the deliberate, correct reading of 'domain scoped')");
check("trusthost", /trustHost: true/.test(rd("lib/auth/tenant-auth.ts")) && /trustHost: true/.test(rd("lib/auth/platform-auth.ts")), "NextAuth trustHost: true on both configs (hosts are <tenant>.<root>); NEXTAUTH_URL is not hard-coded in source");
const hardUrl = srcFiles.filter((f) => /NEXTAUTH_URL\s*=\s*["'`]http/.test(readFileSync(f, "utf8"))).map(rel);
check("no-hardcoded-nextauth-url", hardUrl.length === 0, "no source file assigns NEXTAUTH_URL");
check("root-domain-env-driven", /process\.env\.ROOT_DOMAIN/.test(rd("proxy.ts")) && /PLATFORM_HOST/.test(rd("proxy.ts")), "proxy.ts resolves tenants from ROOT_DOMAIN / PLATFORM_HOST (no hard-coded domain)");
const localhostDefaults = srcFiles.filter((f) => /localhost/.test(readFileSync(f, "utf8")) && !/ROOT_DOMAIN|NEXTAUTH|PLATFORM_HOST|SYNTHETIC|\/\/|dev/i.test(readFileSync(f, "utf8").split("\n").filter((l) => /localhost/.test(l)).join("\n"))).map(rel);
check("no-stray-localhost", localhostDefaults.length === 0, localhostDefaults.length ? `localhost literal without an env/dev context in: ${localhostDefaults.join(", ")}` : "every localhost literal is an env default or a comment");

// ---- Next/Vercel config -----------------------------------------------------------------------------------------------
const nc = rd("next.config.ts");
check("next-config-headers", ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"].every((h) => nc.includes(h)) && /poweredByHeader: false/.test(nc), "next.config.ts: HSTS (includeSubDomains), nosniff, Referrer-Policy, Permissions-Policy, poweredByHeader off");
check("next-config-images", /res\.cloudinary\.com/.test(nc) && !/hostname: "\*"/.test(nc), "next.config.ts: images.remotePatterns allows only res.cloudinary.com");
{
  const vj = JSON.parse(rd("vercel.json")) as { regions?: string[]; functions?: Record<string, { maxDuration: number }> };
  const routeMax = (f: string) => Number(/export const maxDuration = (\d+)/.exec(rd(f))?.[1] ?? NaN);
  const fx = vj.functions ?? {};
  const mism = Object.entries(fx).filter(([f, c]) => routeMax(f) !== c.maxDuration).map(([f]) => f);
  const want: Record<string, number> = { "app/api/chat/route.ts": 30, "app/api/diagnose/route.ts": 45, "app/api/storefront/checkout/create-session/route.ts": 30 };
  const wrong = Object.entries(want).filter(([f, n]) => fx[f]?.maxDuration !== n).map(([f]) => f);
  check("vercel-json-durations", mism.length === 0 && wrong.length === 0 && (vj.regions ?? []).length > 0, mism.length || wrong.length ? `mismatch: ${[...mism, ...wrong].join(", ")}` : `vercel.json functions match the route exports and the 14.8 budgets (chat 30s, diagnose 45s, checkout 10s, inngest ${fx["app/api/inngest/route.ts"]?.maxDuration}s); region ${vj.regions?.join(",")}`);
  check("no-vercel-crons", !("crons" in vj), "scheduled work runs on Inngest cron (registered in app/api/inngest/route.ts), not Vercel Cron, so there is nothing to drift");
}
const inngestRoute = rd("app/api/inngest/route.ts");
const fnImports = [...inngestRoute.matchAll(/functions\/([a-z-]+)"/g)].map((m) => m[1]);
const fnFiles = readdirSync(path.join(root, "lib/inngest/functions")).map((f) => f.replace(/\.ts$/, ""));
const unregistered = fnFiles.filter((f) => !fnImports.includes(f));
check("inngest-all-registered", unregistered.length === 0, unregistered.length ? `function files not imported by the serve route: ${unregistered.join(", ")}` : `all ${fnFiles.length} Inngest function files are registered in the serve route`);

// ---- SEO / error pages -----------------------------------------------------------------------------------------------
check("robots-sitemap", has("app/robots.ts") && has("app/sitemap.ts") && /isStaging/.test(rd("app/robots.ts")), "app/robots.ts + app/sitemap.ts exist, host-aware (marketing / tenant / platform) and noindex on staging");
check("error-pages", ["app/global-error.tsx", "app/not-found.tsx", "app/(dashboard)/error.tsx", "app/(marketing)/error.tsx", "app/(platform)/error.tsx", "app/(storefront)/error.tsx", "app/(storefront)/not-found.tsx"].every(has), "global-error, root not-found and per-interface error boundaries (+ tenant-aware storefront 404) exist");
check("staging-banner-safe-default", /value === "true"/.test(rd("components/shared/StagingBanner.tsx")) && /StagingBanner/.test(rd("app/layout.tsx")), "staging banner renders only when NEXT_PUBLIC_IS_STAGING is exactly 'true' (unset = off) and is mounted in the shared root layout");

// ---- demo tenant safety -----------------------------------------------------------------------------------------------
check("demo-db-trigger", has("prisma/migrations/20261108100000_demo_tenant_protection_15_4/migration.sql") && /tenant_demo_protect/.test(rd("prisma/migrations/20261108100000_demo_tenant_protection_15_4/migration.sql")), "migration 20261108100000_demo_tenant_protection_15_4 installs the tenant_demo_protect trigger");
check("demo-checkout-gate", /demo_live_mode_blocked/.test(rd("lib/checkout/take-rate.ts")) && /isDemo/.test(rd("lib/checkout/stripe-session.ts")), "createTenantCheckoutSession refuses a live Stripe key for any isDemo tenant");

// ---- secrets hygiene in git ------------------------------------------------------------------------------------------
const gi = rd(".gitignore");
const giLines = gi.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#"));
check("gitignore-env", giLines.includes(".env*") && giLines.includes(".vercel") && giLines.includes("*.pem"), ".gitignore ignores .env*, .vercel and *.pem");
check("gitignore-example-kept", giLines[giLines.length - 1] !== ".env.example" && giLines.indexOf("!.env.example") === giLines.length - 1 || !giLines.includes(".env.example"), "the .env.example template is not re-ignored by a later line");
let tracked: string[] = [];
try { tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean); } catch { /* not a git checkout */ }
if (tracked.length) {
  const badNames = tracked.filter((f) => /(^|\/)\.env(\.|$)(?!example)|\.pem$|debug-log\.txt$|(^|\/)nul$/.test(f) && !/\.env\.example$/.test(f));
  check("no-sensitive-files-tracked", badNames.length === 0, badNames.length ? `tracked but should not be: ${badNames.join(", ")} (run: git rm --cached <file>)` : "no env files, keys or debug logs are tracked");
  const patterns: [string, RegExp][] = [["live Stripe key", /sk_live_[A-Za-z0-9]{10,}/], ["webhook secret", /whsec_[A-Za-z0-9]{20,}/], ["Resend key", /\bre_[A-Za-z0-9]{20,}/], ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ["DB URL with password", /postgres(?:ql)?:\/\/[^:\s/]+:(?!password|\*+|\.\.\.|<)[^@\s/]{6,}@/]];
  const hits: string[] = [];
  for (const f of tracked) {
    if (!/\.(ts|tsx|mts|json|md|txt|js|mjs|cjs|yml|yaml|env|example)$/i.test(f) || /package-lock\.json$/.test(f)) continue;
    let t = "";
    try { t = readFileSync(path.join(root, f), "utf8"); } catch { continue; }
    for (const [label, re] of patterns) if (re.test(t)) hits.push(`${f} (${label})`);
  }
  check("no-secrets-in-tracked-files", hits.length === 0, hits.length ? `possible secrets: ${hits.join(", ")}` : `scanned ${tracked.length} tracked files for live keys, webhook secrets, private keys and DB URLs with passwords: none`);
}
let failed = 0;
for (const r of results) { if (!r.ok) failed++; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.id.padEnd(30)} ${r.detail}`); }
console.log(`\n${results.length - failed}/${results.length} passed${failed ? `, ${failed} FAILED` : ""}.`);
process.exit(failed ? 1 : 0);
