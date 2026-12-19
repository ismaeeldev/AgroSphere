// Security review regressions (docs/SECURITY-REVIEW.md). Run: npx tsx tests/auth-security/security-review.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import { uploadBytesMatchDeclared } from "../../lib/upload-sniff";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP")]);
const pdf = Buffer.from("%PDF-1.7\n");
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const html = Buffer.from("<html><script>alert(1)</script></html>");

// M-1: declared type must match the real bytes
assert.equal(uploadBytesMatchDeclared(png, "image/png"), true);
assert.equal(uploadBytesMatchDeclared(jpg, "image/jpeg"), true);
assert.equal(uploadBytesMatchDeclared(webp, "image/webp"), true);
assert.equal(uploadBytesMatchDeclared(pdf, "application/pdf"), true);
assert.equal(uploadBytesMatchDeclared(svg, "image/png"), false, "SVG under a PNG label");
assert.equal(uploadBytesMatchDeclared(html, "image/jpeg"), false, "HTML under a JPEG label");
assert.equal(uploadBytesMatchDeclared(png, "image/jpeg"), false, "PNG bytes under a JPEG label");
assert.equal(uploadBytesMatchDeclared(Buffer.alloc(0), "image/png"), false, "empty");
assert.equal(uploadBytesMatchDeclared(pdf, "image/png"), false);

// Every dashboard upload route must call the sniff helper after reading the bytes.
for (const r of ["agents/upload-image", "case-studies/upload-image", "categories/upload-image", "products/upload-image", "products/upload-label", "settings/upload-image"]) {
  const src = fs.readFileSync(`app/api/dashboard/${r}/route.ts`, "utf8");
  assert.match(src, /uploadBytesMatchDeclared\(buffer, file\.type\)/, `${r} must verify magic bytes`);
}
// A future upload route must not slip in without the check.
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name === "route.ts" ? [`${d}/${e.name}`] : []));
for (const f of walk("app/api/dashboard")) {
  const src = fs.readFileSync(f, "utf8");
  if (/cloudinary\.uploader\.upload_stream/.test(src)) assert.match(src, /uploadBytesMatchDeclared/, `${f} uploads to Cloudinary without magic-byte verification`);
}

// M-2 / L-1: every SECURITY DEFINER function in migrations ends up with PUBLIC EXECUTE revoked and a pg_temp-last search_path.
const mig = fs.readFileSync("prisma/migrations/20261116160000_security_review_definer_hardening/migration.sql", "utf8");
for (const fn of ["get_user_tenant_context", "lookup_reset_token", "lookup_staff_invite"]) {
  assert.ok(mig.includes(`REVOKE ALL ON FUNCTION ${fn}(TEXT) FROM PUBLIC;`));
  assert.ok(mig.includes(`GRANT EXECUTE ON FUNCTION ${fn}(TEXT) TO app_user;`));
}
assert.equal((mig.match(/SET search_path = public, pg_temp/g) ?? []).length, 12);

// ---- L-2: spoofed forwarding headers must not mint rate-limit identities ------------------------------------------------------------
{
  const { clientIp, UNTRUSTED_IP } = await import("../../lib/rate-limit/ip");
  const { decideEdgeLimit } = await import("../../lib/rate-limit/edge");
  const { createMemoryStore } = await import("../../lib/rate-limit/store");
  const { checkDiagnosisIpRateLimit } = await import("../../lib/diagnosis/rate-limit");
  const { runLoginAttempt } = await import("../../lib/rate-limit/login-guard");
  const hdr = (ip: string) => new Headers({ "x-forwarded-for": ip, "x-real-ip": ip, "x-vercel-forwarded-for": ip });
  const prod = { NODE_ENV: "production" } as Record<string, string>;
  assert.equal(clientIp(hdr("1.2.3.4"), prod), UNTRUSTED_IP, "untrusted production: headers ignored");
  assert.equal(clientIp(hdr("1.2.3.4"), { NODE_ENV: "development" }), "unknown", "dev: constant that diagnose does not limit");
  assert.equal(clientIp(hdr("1.2.3.4"), { ...prod, VERCEL: "1" }), "1.2.3.4", "Vercel: platform header honoured");
  assert.equal(clientIp(new Headers({ "x-real-ip": "9.9.9.9", "x-forwarded-for": "8.8.8.8, 7.7.7.7" }), { ...prod, TRUST_PROXY: "1" }), "9.9.9.9");
  assert.equal(clientIp(new Headers({ "x-vercel-forwarded-for": "6.6.6.6", "x-forwarded-for": "8.8.8.8" }), { ...prod, TRUST_PROXY: "1" }), "8.8.8.8", "x-vercel-* ignored off Vercel");

  // Edge limiter: 200 requests, each with a fresh spoofed X-Forwarded-For, still share one bucket and get limited (auth rule: 60 / 15 min).
  const edgeStore = createMemoryStore();
  let limited = 0;
  for (let i = 0; i < 200; i++) {
    const d = await decideEdgeLimit({ pathname: "/api/auth/credentials-login", method: "POST", ip: clientIp(hdr(`10.0.${i >> 8}.${i & 255}`), prod), scope: "t", store: edgeStore });
    if (d.action === "limit") limited++;
  }
  assert.ok(limited >= 100, `edge limiter must bite despite rotating headers (limited=${limited})`);

  // Diagnose 10/hour per-IP limiter (production, untrusted): rotation cannot reset it.
  const dStore = createMemoryStore();
  let allowed = 0;
  const { DIAGNOSIS_IP_RATE_LIMITS } = await import("../../lib/diagnosis/config");
  const cap = DIAGNOSIS_IP_RATE_LIMITS.hour.max; // read from the config so this test cannot go stale when the cap is tuned (F-2745)
  for (let i = 0; i < cap + 20; i++) if ((await checkDiagnosisIpRateLimit("tenantX", clientIp(hdr(`10.1.0.${i}`), prod), dStore)).allowed) allowed++;
  assert.ok(allowed <= cap, `diagnose per-IP hourly cap holds under spoofing (allowed=${allowed}, cap=${cap})`);

  // Login per-IP ceiling (30 / 15 min): rotation cannot reset it.
  const lStore = createMemoryStore();
  let throttled = 0;
  for (let i = 0; i < 60; i++) {
    const r = await runLoginAttempt("tenant", `victim${i}@x.test`, clientIp(hdr(`10.2.0.${i}`), prod), async () => false, lStore);
    if ("throttled" in r) throttled++;
  }
  assert.ok(throttled >= 20, `login per-IP ceiling holds under spoofing (throttled=${throttled})`);
}

// ---- L-3 / L-4 / L-5 / L-6 / L-7 / L-8 (static + unit) -------------------------------------------------------------------------------
{
  const nc = fs.readFileSync("next.config.ts", "utf8");
  assert.match(nc, /CLOUDINARY_CLOUD_NAME/);
  assert.match(nc, /pathname: CLOUDINARY_PATH/);
  const { isTenantImageUrl } = await import("../../lib/case-studies/shared");
  const prevCloud = process.env.CLOUDINARY_CLOUD_NAME;
  process.env.CLOUDINARY_CLOUD_NAME = "mycloud";
  assert.equal(isTenantImageUrl("https://res.cloudinary.com/mycloud/image/upload/agrosphere/T1/officers/a.png", "T1"), true);
  assert.equal(isTenantImageUrl("https://res.cloudinary.com/othercloud/image/upload/agrosphere/T1/officers/a.png", "T1"), false, "other account");
  assert.equal(isTenantImageUrl("https://res.cloudinary.com/mycloud/image/upload/agrosphere/T2/officers/a.png", "T1"), false, "other tenant folder");
  if (prevCloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME; else process.env.CLOUDINARY_CLOUD_NAME = prevCloud;
  const agents = fs.readFileSync("app/api/dashboard/agents/route.ts", "utf8");
  assert.match(agents, /isTenantImageUrl\(newOfficer\.image, tenantId\)/, "officer image uses the shared tenant-folder validator");

  const hand = fs.readFileSync("app/api/impersonation-handoff/route.ts", "utf8");
  assert.match(hand, /NODE_ENV === "production" \? "closed" : "memory"/, "handoff single-use fails closed in production");

  const signup = fs.readFileSync("app/api/customer/signup/route.ts", "utf8");
  assert.ok(!/apiError\(409/.test(signup), "signup must not return a distinguishable 409 for an existing account");
  assert.match(signup, /sendAccountExistsNotice/);

  const { handlerRows } = await import("../../scripts/checks/check-route-guards.mts");
  const probe = `import { withErrorHandling } from "@/lib/with-error-handling";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute } from "@/lib/orders/route-guard";
async function put(req: Request) { await guardOrdersRoute(req); return Response.json({}); }
async function post(req: Request) { return Response.json({}); }
export const PUT = withErrorHandling(withCsrfCheck(sub, put));
export const POST = withErrorHandling(withCsrfCheck(sub, post));
export async function DELETE(req: Request) { await guardOrdersRoute(req); return Response.json({}); }`;
  const rows = Object.fromEntries(handlerRows(process.cwd(), "app/api/x/route.ts", probe).map((r) => [r.method, r]));
  assert.equal(rows.PUT.guard, true);
  assert.equal(rows.POST.guard, false, "an unguarded POST is no longer vouched for by the guarded PUT in the same file");
  assert.equal(rows.DELETE.csrf, false);
  assert.equal(rows.DELETE.wrapped, false);
  assert.equal(rows.PUT.wrapped && rows.PUT.csrf, true);

  const { assertBodyWithinCap, JSON_BODY_LIMIT, AUTH_BODY_LIMIT } = await import("../../lib/body-limit");
  const mk = (url: string, len: number, type = "application/json", method = "POST") => new Request(url, { method, headers: { "content-type": type, "content-length": String(len) } });
  assert.doesNotThrow(() => assertBodyWithinCap(mk("http://x/api/dashboard/products", JSON_BODY_LIMIT)));
  assert.throws(() => assertBodyWithinCap(mk("http://x/api/dashboard/products", JSON_BODY_LIMIT + 1)), (e: { status?: number }) => e.status === 413);
  assert.doesNotThrow(() => assertBodyWithinCap(mk("http://x/api/auth/credentials-login", AUTH_BODY_LIMIT)));
  assert.throws(() => assertBodyWithinCap(mk("http://x/api/auth/credentials-login", AUTH_BODY_LIMIT + 1)), (e: { status?: number }) => e.status === 413);
  assert.throws(() => assertBodyWithinCap(mk("http://x/api/customer/signup", 70_000)), (e: { status?: number }) => e.status === 413);
  assert.doesNotThrow(() => assertBodyWithinCap(mk("http://x/api/dashboard/products/upload-image", 5_000_000, "multipart/form-data; boundary=x")), "uploads keep their own limits");
  assert.doesNotThrow(() => assertBodyWithinCap(mk("http://x/api/dashboard/products", 5_000_000, "application/json", "GET")));
}

// ---- M-3 (static; the database behaviour is tests/auth-security/session-token-hash-db.test.mts) -------------------------------------------------
{
  const { hashSessionToken } = await import("../../lib/auth/session-token");
  const t = "a".repeat(64);
  assert.match(hashSessionToken(t), /^[0-9a-f]{64}$/);
  assert.notEqual(hashSessionToken(t), t);
  const migM3 = fs.readFileSync("prisma/migrations/20261117090000_hash_session_tokens/migration.sql", "utf8");
  assert.match(migM3, /DELETE FROM "Session"/);
  // No code may look a Session up by a raw cookie value: every prisma.session call keyed by sessionToken must pass through the hash.
  const files: string[] = [];
  const w = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) w(p); else if (/\.(ts|tsx)$/.test(e.name)) files.push(p); } };
  ["app", "lib"].forEach(w);
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(/session\.(findUnique|findFirst|update|updateMany|delete|deleteMany)\(\{[^}]*?sessionToken[^}]*/g)) {
      // `{ not: currentHash }` is fine when the variable itself comes from hashSessionToken(...) in the same file.
      const viaHashedVar = /sessionToken:\s*(\{\s*not:\s*)?currentHash\b/.test(m[0]) && /currentHash\s*=\s*[^;]*hashSessionToken\(/.test(src);
      // a variable assigned from hashSessionToken(...) earlier in the same file (e.g. `const hashed = hashSessionToken(data.sessionToken)`)
      const hashedName = /sessionToken:\s*(\{\s*not:\s*)?(\w+)\b/.exec(m[0])?.[2];
      const viaAssignedHash = !!hashedName && new RegExp(`\\b${hashedName}\\s*=\\s*[^;]*hashSessionToken\\(`).test(src);
      assert.ok(/sessionToken:\s*hashSessionToken\(/.test(m[0]) || viaHashedVar || viaAssignedHash,`${f}: Session looked up by an unhashed token: ${m[0].slice(0, 80)}`);
    }
  }
}

console.log("ok  security review regressions");
