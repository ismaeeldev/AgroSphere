// Audit D LIVE: credential stuffing across spoofed IPs (SD-413), lockout, enumeration/timing (SD-337). Uses throwaway accounts only.
const tenantHost = "auditd2.localhost:3300";
async function attempt(host: string, path: string, email: string, ip: string, body: Record<string, unknown> = {}) {
  const t = Date.now();
  const r = await fetch(`http://${host}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: `http://${host}`, "x-forwarded-for": ip }, body: JSON.stringify({ email, password: "Wrong-Password-1!", ...body }), signal: AbortSignal.timeout(120000) });
  const txt = await r.text(); return { s: r.status, ms: Date.now() - t, b: txt.slice(0, 110), ra: r.headers.get("retry-after") };
}
async function run(label: string, host: string, path: string, email: string, n: number) {
  const out: string[] = [];
  for (let i = 0; i < n; i++) { const a = await attempt(host, path, email, `203.0.113.${10 + i}`); out.push(`${i + 1}:${a.s}/${a.ms}ms${a.ra ? "/ra" + a.ra : ""}`); }
  console.log(label, out.join(" "));
}
await run("customer login KNOWN   email, rotating XFF:", tenantHost, "/api/customer/login", "cust@auditd2.test", 14);
await run("customer login UNKNOWN email, rotating XFF:", tenantHost, "/api/customer/login", "ghost-d1@auditd2.test", 14);
const a = await attempt(tenantHost, "/api/customer/login", "cust@auditd2.test", "198.51.100.77"); console.log("known after lock, fresh IP:", a.s, a.b, a.ra);
const b = await attempt(tenantHost, "/api/customer/login", "ghost-d1@auditd2.test", "198.51.100.78"); console.log("unknown after lock, fresh IP:", b.s, b.b, b.ra);
await run("platform login UNKNOWN email, rotating XFF:", "admin.localhost:3300", "/api/platform-auth/credentials-login", "ghost-d2@agrosphere.test", 14);
const c = await attempt("admin.localhost:3300", "/api/platform-auth/credentials-login", "ghost-d2@agrosphere.test", "198.51.100.79"); console.log("platform unknown after lock fresh IP:", c.s, c.b, c.ra);
