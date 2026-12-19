// Module 15.2 (SRS 5.9) - wildcard DNS + SSL verification. All I/O is injected (DomainDeps) so the logic is unit-tested against
// fakes; scripts/checks/verify-wildcard-domain.mts wires the real dns/tls/fetch implementations and runs it against a live domain later.
//
// Why this matters: automatic wildcard certificates (Let's Encrypt DNS-01) only work when the root domain's NAMESERVERS point at
// Vercel. Behind a third-party DNS/WAF layer the wildcard cert is NOT issued automatically and each tenant subdomain must be
// registered via the Vercel domains API (the scripted fallback, 15.2 step 3). Check 1 tells the operator which world they are in.
import dns from "node:dns/promises";
import tls from "node:tls";

export interface CertInfo { subject: string; san: string[]; validTo: Date; issuer: string; authorized: boolean; authError?: string }
export interface HttpResult { status: number; location?: string }
export interface DomainDeps {
  resolve4(host: string): Promise<string[]>;
  resolveCname(host: string): Promise<string[]>;
  resolveNs(host: string): Promise<string[]>;
  tlsProbe(host: string, servername: string): Promise<CertInfo>;
  http(url: string): Promise<HttpResult>;
  now(): Date;
  randomLabel(): string;
}
export type CheckStatus = "pass" | "fail" | "warn" | "info";
export interface Check { id: string; status: CheckStatus; detail: string }

/** RFC 6125: `*.example.com` covers exactly one label (a.example.com) and NOT the apex nor a.b.example.com. */
export function certCoversHost(san: string[], host: string): boolean {
  const h = host.toLowerCase();
  return san.some((raw) => {
    const s = raw.toLowerCase().replace(/^dns:/, "");
    if (s === h) return true;
    if (!s.startsWith("*.")) return false;
    const suffix = s.slice(1); // ".example.com"
    return h.endsWith(suffix) && !h.slice(0, -suffix.length).includes(".") && h.slice(0, -suffix.length).length > 0;
  });
}

const safe = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };
const MS_DAY = 86_400_000;

export interface VerifyOptions { tenantSubdomain?: string; adminHost?: string; minCertDays?: number }

export async function verifyWildcardDomain(domain: string, deps: DomainDeps, opts: VerifyOptions = {}): Promise<Check[]> {
  const out: Check[] = [];
  const add = (id: string, status: CheckStatus, detail: string) => out.push({ id, status, detail });
  const tenant = opts.tenantSubdomain ?? "demo";
  const admin = opts.adminHost ?? `admin.${domain}`;
  const minDays = opts.minCertDays ?? 14;

  // 1. DNS architecture
  const ns = (await safe(deps.resolveNs(domain))) ?? [];
  if (ns.length === 0) add("nameservers", "warn", "could not resolve NS records (is this a registered apex domain?)");
  else if (ns.some((n) => /vercel-dns\.com\.?$/i.test(n))) add("nameservers", "pass", `nameservers point directly to Vercel (${ns.length}); automatic wildcard SSL (DNS-01) applies`);
  else add("nameservers", "warn", `nameservers are NOT Vercel's (${ns.map((n) => n.replace(/\.$/, "")).join(", ")}): wildcard certificates will not auto-issue; use the scripted per-tenant domain registration fallback (docs/dns-ssl-setup.md)`);

  // 2. apex resolves
  const apexA = (await safe(deps.resolve4(domain))) ?? [];
  const apexC = apexA.length ? [] : ((await safe(deps.resolveCname(domain))) ?? []);
  add("apex-dns", apexA.length || apexC.length ? "pass" : "fail", apexA.length || apexC.length ? "apex resolves" : "apex does not resolve");

  // 3. wildcard DNS: a label nobody registered must still resolve
  const random = `wc-${deps.randomLabel()}.${domain}`;
  const wild = (await safe(deps.resolve4(random))) ?? (await safe(deps.resolveCname(random))) ?? [];
  add("wildcard-dns", wild.length ? "pass" : "fail", wild.length ? "an unregistered random subdomain resolves (wildcard record present)" : "an unregistered random subdomain does NOT resolve: add *.<domain> (A/CNAME to Vercel) or use Vercel nameservers");

  // 4. wildcard certificate via a real handshake on a random subdomain
  const cert = await safe(deps.tlsProbe(random, random));
  if (!cert) add("wildcard-cert", "fail", "TLS handshake to a random subdomain failed");
  else {
    const covers = certCoversHost(cert.san, random);
    const days = Math.floor((cert.validTo.getTime() - deps.now().getTime()) / MS_DAY);
    if (!cert.authorized) add("wildcard-cert", "fail", `certificate not trusted: ${cert.authError ?? "unknown error"}`);
    else if (!covers) add("wildcard-cert", "fail", `certificate does not cover a random subdomain (SAN: ${cert.san.join(", ") || "none"}); a wildcard SAN (*.${domain}) is required`);
    else if (!cert.san.some((s) => s.toLowerCase().replace(/^dns:/, "") === `*.${domain}`.toLowerCase())) add("wildcard-cert", "warn", "random subdomain is covered but not by a *.domain SAN (per-host certificate: fine only for the scripted fallback)");
    else if (days < minDays) add("wildcard-cert", "fail", `wildcard certificate expires in ${days} days (< ${minDays})`);
    else add("wildcard-cert", "pass", `trusted wildcard certificate (*.${domain}), ${days} days left, issuer ${cert.issuer}`);
  }

  // 5. apex certificate
  const apexCert = await safe(deps.tlsProbe(domain, domain));
  if (!apexCert) add("apex-cert", "fail", "TLS handshake to the apex failed");
  else add("apex-cert", apexCert.authorized && certCoversHost(apexCert.san, domain) ? "pass" : "fail", apexCert.authorized ? (certCoversHost(apexCert.san, domain) ? "apex certificate trusted and covers the apex" : "apex certificate does not cover the apex name") : `apex certificate not trusted: ${apexCert.authError ?? "unknown"}`);

  // 6. a real tenant subdomain serves HTTPS
  const t = await safe(deps.http(`https://${tenant}.${domain}/`));
  add("tenant-subdomain", t && t.status < 500 ? "pass" : "fail", t ? `https://${tenant}.${domain}/ -> HTTP ${t.status}` : `https://${tenant}.${domain}/ unreachable`);

  // 7. SRS 2.1.1: apex hard-redirects to admin login
  const r = await safe(deps.http(`https://${domain}/`));
  if (!r) add("apex-redirect", "fail", "apex unreachable over HTTPS");
  else if (!(r.status >= 300 && r.status < 400) || !r.location?.includes(`${admin}/super-admin/login`)) add("apex-redirect", "fail", `apex returned HTTP ${r.status}; expected a redirect to https://${admin}/super-admin/login`);
  else add("apex-redirect", r.status === 302 ? "pass" : "warn", r.status === 302 ? "apex 302-redirects to the Super Admin login (SRS 2.1.1)" : `apex redirects but with HTTP ${r.status} (SRS 2.1.1 specifies 302)`);

  // 8. platform host serves
  const a = await safe(deps.http(`https://${admin}/super-admin/login`));
  add("admin-host", a && a.status < 500 ? "pass" : "fail", a ? `https://${admin}/super-admin/login -> HTTP ${a.status}` : `https://${admin} unreachable`);
  return out;
}

/** `opts` exists so the real TLS probe can be pointed at a local test server (tests): port/connectHost/ca override only the socket, never the SNI name. */
export function realDomainDeps(opts: { tlsPort?: number; connectHost?: string; ca?: string } = {}): DomainDeps {
  return {
    resolve4: (h) => dns.resolve4(h),
    resolveCname: (h) => dns.resolveCname(h),
    resolveNs: (h) => dns.resolveNs(h),
    now: () => new Date(),
    randomLabel: () => Math.random().toString(36).slice(2, 10),
    tlsProbe: (host, servername) =>
      new Promise<CertInfo>((resolve, reject) => {
        const sock = tls.connect({ host: opts.connectHost ?? host, port: opts.tlsPort ?? 443, servername, rejectUnauthorized: false, ca: opts.ca, timeout: 10_000 }, () => {
          const c = sock.getPeerCertificate();
          const san = String(c.subjectaltname ?? "").split(",").map((s) => s.trim().replace(/^DNS:/i, "")).filter(Boolean);
          resolve({ subject: String(c.subject?.CN ?? ""), san, validTo: new Date(c.valid_to), issuer: String(c.issuer?.O ?? c.issuer?.CN ?? ""), authorized: sock.authorized, authError: sock.authorizationError ? String(sock.authorizationError) : undefined });
          sock.end();
        });
        sock.on("error", reject);
        sock.on("timeout", () => { sock.destroy(); reject(new Error("timeout")); });
      }),
    http: async (url) => {
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
      return { status: res.status, location: res.headers.get("location") ?? undefined };
    },
  };
}
