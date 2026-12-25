// Module 15.5 (SRS 5.12a "release verification") - post-deploy smoke test of the four interfaces. Pure logic over an injected
// fetch so it is unit-tested against a local fake server now and runs against the real deployment later (scripts/ops/smoke-test.mts).
// Read-only except the optional demo logins, which only ever use the PUBLISHED demo credentials against the demo tenant.
export interface SmokeTargets { marketing: string; admin: string; tenant: string } // origins, no trailing slash
export interface SmokeOptions { production: boolean; /** staging deployment: every interface must show the staging banner, robots disallow all, sitemap empty */ staging?: boolean; demoLogin?: { email: string; password: string; customerEmail?: string } }
export interface SmokeResult { id: string; interface: "marketing" | "super-admin" | "dashboard" | "storefront" | "cross"; ok: boolean; detail: string }

type F = typeof fetch;
const get = (f: F, url: string, init: RequestInit = {}) => f(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });

function headerChecks(h: Headers, production: boolean): string[] {
  const problems: string[] = [];
  if (!h.get("content-security-policy") && !(h.get("content-security-policy-report-only") && !production)) problems.push("no enforced Content-Security-Policy");
  if (production && !h.get("strict-transport-security")) problems.push("no Strict-Transport-Security");
  if (h.get("x-content-type-options") !== "nosniff") problems.push("no X-Content-Type-Options: nosniff");
  if (h.get("x-powered-by")) problems.push("X-Powered-By is exposed");
  return problems;
}

export async function runSmoke(t: SmokeTargets, f: F, o: SmokeOptions): Promise<SmokeResult[]> {
  const out: SmokeResult[] = [];
  const add = (id: string, iface: SmokeResult["interface"], ok: boolean, detail: string) => out.push({ id, interface: iface, ok, detail });
  const page = async (id: string, iface: SmokeResult["interface"], url: string, expect = 200) => {
    try {
      const r = await get(f, url);
      const body = r.status === expect ? await r.text() : "";
      const problems = r.status === expect ? headerChecks(r.headers, o.production) : [];
      if (o.production && /STAGING ENVIRONMENT/.test(body)) problems.push("staging banner text present on production");
      if (o.staging && r.status === expect && !/data-staging-banner/.test(body)) problems.push("staging banner missing (NEXT_PUBLIC_IS_STAGING must be true on staging)");
      add(id, iface, r.status === expect && problems.length === 0, r.status !== expect ? `HTTP ${r.status}, expected ${expect}` : problems.length ? problems.join("; ") : `HTTP ${r.status}, security headers ok`);
    } catch (e) {
      add(id, iface, false, `request failed: ${(e as Error).name}`);
    }
  };

  await page("marketing-home", "marketing", `${t.marketing}/`);
  await page("super-admin-login", "super-admin", `${t.admin}/super-admin/login`);
  await page("dashboard-login", "dashboard", `${t.tenant}/dashboard/login`);
  await page("storefront-home", "storefront", `${t.tenant}/`);
  await page("storefront-products", "storefront", `${t.tenant}/products`);

  try {
    const r = await get(f, `${t.marketing}/super-admin`);
    const loc = r.headers.get("location") ?? "";
    add("root-redirect", "cross", r.status === 302 && loc.includes("/super-admin/login") && loc.startsWith(t.admin), r.status === 302 ? `302 -> admin login` : `HTTP ${r.status}, expected 302 to the admin login`);
  } catch (e) { add("root-redirect", "cross", false, `request failed: ${(e as Error).name}`); }

  for (const [name, origin, wantDisallowAll] of [["admin", t.admin, true], ["tenant", t.tenant, false], ["marketing", t.marketing, false]] as const) {
    try {
      const txt = await (await get(f, `${origin}/robots.txt`)).text();
      const disallowAll = /Disallow:\s*\/\s*$/m.test(txt);
      add(`robots-${name}`, "cross", (wantDisallowAll || o.staging) ? disallowAll : !disallowAll && /Sitemap:/i.test(txt), (wantDisallowAll || o.staging) ? (disallowAll ? "platform host is not indexable" : "platform host robots.txt must disallow everything") : disallowAll ? "robots.txt blocks the whole site" : /Sitemap:/i.test(txt) ? "indexable with a Sitemap line" : "no Sitemap line");
    } catch (e) { add(`robots-${name}`, "cross", false, `request failed: ${(e as Error).name}`); }
  }
  try {
    const r = await get(f, `${t.tenant}/sitemap.xml`);
    const xml = await r.text();
    if (o.staging) add("sitemap-tenant", "storefront", r.status === 200 && !xml.includes(`${t.tenant}/products`), "staging sitemap is empty (not indexable)");
    else add("sitemap-tenant", "storefront", r.status === 200 && xml.includes("<urlset") && xml.includes(`${t.tenant}/products`), r.status === 200 ? "tenant sitemap lists this tenant's pages" : `HTTP ${r.status}`);
  } catch (e) { add("sitemap-tenant", "storefront", false, `request failed: ${(e as Error).name}`); }

  // Module 15 gap-closure: CSP nonce presence + per-request uniqueness, CSP report sink, Inngest endpoint health.
  try {
    const nonceOf = async () => /'nonce-([^']+)'/.exec((await get(f, `${t.marketing}/`)).headers.get("content-security-policy") ?? "")?.[1];
    const a = await nonceOf();
    const b = await nonceOf();
    add("csp-nonce-unique", "cross", !!a && !!b && a !== b && a.length >= 16, !a || !b ? "no nonce in the CSP header" : a === b ? "nonce is reused across requests" : "fresh nonce per request");
  } catch (e) { add("csp-nonce-unique", "cross", false, `request failed: ${(e as Error).name}`); }
  try {
    const r = await get(f, `${t.marketing}/api/csp-report`, { method: "POST", headers: { "content-type": "application/csp-report" }, body: JSON.stringify({ "csp-report": { "document-uri": `${t.marketing}/`, "violated-directive": "script-src", "blocked-uri": "smoke-test" } }) });
    add("csp-report-sink", "cross", r.status === 204, r.status === 204 ? "204 No Content" : `HTTP ${r.status}, expected 204`);
  } catch (e) { add("csp-report-sink", "cross", false, `request failed: ${(e as Error).name}`); }
  try {
    const r = await get(f, `${t.marketing}/api/inngest`);
    const j = r.status === 200 ? ((await r.json().catch(() => null)) as { function_count?: number } | null) : null;
    add("inngest-endpoint", "cross", r.status === 200 && !!j && typeof j.function_count === "number" && j.function_count > 0, r.status !== 200 ? `HTTP ${r.status}, expected 200` : j && (j.function_count ?? 0) > 0 ? `serving ${j.function_count} functions` : "endpoint reachable but no functions registered");
  } catch (e) { add("inngest-endpoint", "cross", false, `request failed: ${(e as Error).name}`); }

  if (o.demoLogin) {
    const login = async (id: string, iface: "dashboard" | "storefront", path: string, email: string) => {
      try {
        const r = await get(f, `${t.tenant}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: t.tenant }, body: JSON.stringify({ email, password: o.demoLogin!.password }) });
        const cookie = (r.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.().some((c) => /session/i.test(c) && /HttpOnly/i.test(c)) ?? false;
        add(id, iface, r.status === 200 && cookie, r.status === 200 ? (cookie ? "login ok, HttpOnly session cookie set" : "login ok but no HttpOnly session cookie") : `HTTP ${r.status}`);
      } catch (e) { add(id, iface, false, `request failed: ${(e as Error).name}`); }
    };
    await login("dashboard-demo-login", "dashboard", "/api/auth/credentials-login", o.demoLogin.email);
    await login("storefront-demo-login", "storefront", "/api/customer/login", o.demoLogin.customerEmail ?? "farmer@agrosphere.com");
  }
  return out;
}

export function targetsForDomain(root: string, tenant = "demo", scheme: "https" | "http" = "https"): SmokeTargets {
  return { marketing: `${scheme}://${root}`, admin: `${scheme}://admin.${root}`, tenant: `${scheme}://${tenant}.${root}` };
}
