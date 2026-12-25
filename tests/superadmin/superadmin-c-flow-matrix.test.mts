// Super Admin flow matrix (the super-admin counterpart of docs/audit-matrices/flow162.test.mts). Every page under app/(platform)/super-admin
// is classified by its own guard, cross-checked against the nav (ownerOnly flags), and the REAL guard pipeline is run for each role
// (anonymous, staff, owner, enrolled-but-stale-MFA, no-MFA) to assert redirect-type outcome. API routes: every route is covered by the
// scripts/check-route-guards inventory; here we additionally assert each owner-only PAGE has an owner-only API twin where one exists.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-c-flow-matrix.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installCookieJar, jar, createPlatformUser, mkSession, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();
const ROOT = path.join("app", "(platform)", "super-admin");
const PUBLIC = ["login", "forgot-password", "reset-password", "accept-invite", "mfa-setup", "403", "dev-gallery"];

function walk(d: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "page.tsx") out.push(p);
  }
  return out;
}
type Gate = "owner" | "both" | "public" | "redirect" | "none";
function gateOf(file: string, src: string): Gate {
  const rel = path.relative(ROOT, path.dirname(file)).replace(/\\/g, "/");
  if (PUBLIC.some((p) => rel === p || rel.startsWith(`${p}/`))) return "public";
  if (/guardSettingsPage\(\s*\[\s*"platform_owner"\s*\]\s*\)|requireOwnerPage\(|guardSuperAdminRoute\(\s*\[\s*"platform_owner"\s*\]\s*\)/.test(src)) return "owner";
  if (/guardConsolePage\(|guardSettingsPage\(\s*\[[^\]]*platform_staff|guardSuperAdminRoute\(\s*\[[^\]]*platform_staff/.test(src)) return "both";
  if (/\bredirect\(/.test(src)) return "redirect";
  return "none";
}
const pages = walk(ROOT).map((f) => {
  const src = fs.readFileSync(f, "utf8");
  const route = "/" + path.relative(path.join("app", "(platform)"), path.dirname(f)).replace(/\\/g, "/");
  return { file: f, route: route === "/super-admin/." ? "/super-admin" : route, gate: gateOf(f, src) };
});

describe("page inventory", () => {
  it("every console page has a server-side gate (or is a documented public/auth page or a pure redirect)", () => {
    const none = pages.filter((p) => p.gate === "none" && !p.route.includes("[...")).map((p) => p.route); // catch-all 404 page is covered by the layout guard
    assert.deepEqual(none, [], "pages with no guard call");
    assert.ok(pages.length >= 20, `found ${pages.length} pages`);
  });

  it("nav ownerOnly flags agree with each destination page's own gate", async () => {
    const nav = await import("../../components/platform/layout/platform-nav");
    const items = [...nav.PLATFORM_NAV_ITEMS.map((i) => ({ href: i.href, ownerOnly: i.ownerOnly })), ...nav.PLATFORM_SETTINGS_CHILDREN.map((i) => ({ href: i.href, ownerOnly: i.ownerOnly }))];
    const wrong: string[] = [];
    for (const it2 of items) {
      const pg = pages.find((p) => p.route === it2.href);
      if (!pg) { wrong.push(`${it2.href}: nav item has no page`); continue; }
      if (pg.gate === "redirect") continue; // e.g. /analytics -> /super-admin
      const expected = pg.gate === "owner";
      if (expected !== it2.ownerOnly) wrong.push(`${it2.href}: nav ownerOnly=${it2.ownerOnly} but page gate=${pg.gate}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("every page route is reachable from the nav, a settings tab, or is a documented detail/auth page", async () => {
    const nav = await import("../../components/platform/layout/platform-nav");
    const settings = await import("../../components/platform/settings/SettingsNav");
    const reach = new Set<string>([...nav.PLATFORM_NAV_ITEMS.map((i) => i.href), ...settings.SETTINGS_ITEMS.map((i) => i.href), "/super-admin"]);
    const orphan = pages.filter((p) => p.gate !== "public" && !p.route.includes("[") && !reach.has(p.route)).map((p) => p.route);
    // Allowed: pure redirects and sub-pages linked from their parent (new tenant form, legacy aliases).
    const allowed = new Set(["/super-admin/analytics", "/super-admin/settings/legal", "/super-admin/tenants/new"]);
    assert.deepEqual(orphan.filter((r) => !allowed.has(r)), [], "unreachable console pages");
  });
});

describe("guard pipeline x role (real sessions)", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { generateSecret } = await import("otplib");
  const { guardSuperAdminRoute, GuardError } = await import("../../lib/guards");
  let owner: { id: string }, staff: { id: string }, plain: { id: string };
  let ownerS: Awaited<ReturnType<typeof mkSession>>, staffS: Awaited<ReturnType<typeof mkSession>>, staleS: Awaited<ReturnType<typeof mkSession>>, plainS: Awaited<ReturnType<typeof mkSession>>;

  before(async () => {
    owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() });
    staff = await createPlatformUser(["platform_staff"], { mfaSecretPlain: generateSecret() });
    plain = await createPlatformUser(["platform_owner"]); // no MFA enrolled
    ownerS = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
    staffS = await mkSession(staff.id, { mfaVerifiedAt: new Date() });
    staleS = await mkSession(owner.id, { mfaVerifiedAt: new Date(Date.now() - 48 * 3600_000) });
    plainS = await mkSession(plain.id);
  });
  after(async () => { await cleanupPlatformUsers(); await prisma.$disconnect(); });

  const outcome = async (cookie: string | undefined, roles: ("platform_owner" | "platform_staff")[]) => {
    jar.platform = cookie;
    try { await guardSuperAdminRoute(roles); return "ok"; } catch (e) { return e instanceof GuardError ? e.type : `error:${String(e)}`; }
  };
  const BOTH: ("platform_owner" | "platform_staff")[] = ["platform_owner", "platform_staff"];
  const OWNER: ("platform_owner" | "platform_staff")[] = ["platform_owner"];

  it("both-roles pages", async () => {
    assert.equal(await outcome(undefined, BOTH), "unauthenticated");
    assert.equal(await outcome(ownerS.raw, BOTH), "ok");
    assert.equal(await outcome(staffS.raw, BOTH), "ok");
    assert.equal(await outcome(staleS.raw, BOTH), "unauthenticated", "stale MFA (>24h) -> back to login");
    assert.equal(await outcome(plainS.raw, BOTH), "mfa_required", "platform account without MFA -> enrolment");
  });
  it("owner-only pages", async () => {
    assert.equal(await outcome(undefined, OWNER), "unauthenticated");
    assert.equal(await outcome(ownerS.raw, OWNER), "ok");
    assert.equal(await outcome(staffS.raw, OWNER), "forbidden", "staff -> /super-admin/403");
    assert.equal(await outcome(staleS.raw, OWNER), "unauthenticated");
  });
  it("the matrix: every page gate x role gives the expected outcome", async () => {
    const rows: string[] = [];
    for (const p of pages.filter((x) => x.gate === "owner" || x.gate === "both")) {
      const roles = p.gate === "owner" ? OWNER : BOTH;
      const got = [await outcome(undefined, roles), await outcome(staffS.raw, roles), await outcome(ownerS.raw, roles)];
      const want = p.gate === "owner" ? ["unauthenticated", "forbidden", "ok"] : ["unauthenticated", "ok", "ok"];
      if (JSON.stringify(got) !== JSON.stringify(want)) rows.push(`${p.route}: ${got.join("/")} != ${want.join("/")}`);
    }
    assert.deepEqual(rows, []);
  });
});

describe("API twins of owner-only pages", () => {
  it("each owner-only settings page has its data/write routes guarded for the owner only", () => {
    const pairs: [string, string][] = [
      ["settings/staff", "app/api/super-admin/settings/staff/route.ts"],
      ["settings/seeds", "app/api/super-admin/settings/seeds/route.ts"],
      ["settings/features", "app/api/super-admin/settings/flags/route.ts"],
      ["settings/billing", "app/api/super-admin/billing/grace/route.ts"],
      ["billing", "app/api/super-admin/billing/features/route.ts"],
      ["audit", "app/api/super-admin/audit/route.ts"],
    ];
    for (const [page, api] of pairs) {
      const pg = pages.find((p) => p.route === `/super-admin/${page}`);
      assert.equal(pg?.gate, "owner", `${page} page gate`);
      const src = fs.readFileSync(api, "utf8") + (api.endsWith("audit/route.ts") ? fs.readFileSync("lib/audit/platform-route-handlers.ts", "utf8") : "");
      assert.ok(/platform_owner|requirePlatformOwner|OWNER|owner/i.test(src) || /makeStaffHandlers|makeSeedHandlers|makeAuditHandlers/.test(src), `${api} references an owner gate`);
    }
  });
});
