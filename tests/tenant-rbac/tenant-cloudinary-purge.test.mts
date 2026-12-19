// Unit: purgeTenantCloudinaryAssets with a fake Admin client (prefix safety, pagination, retries, error isolation, id validation).
// Run: npx tsx tests/tenant-rbac/tenant-cloudinary-purge.test.mts
import assert from "node:assert/strict";
import { purgeTenantCloudinaryAssets, tenantAssetPrefixes, isValidTenantIdForPurge, type CloudinaryAdminLike } from "../../lib/cloudinary/purge-tenant-assets";

const ID = "cmabcdefghij0123456789xyz"; // 25 chars, cuid-like
const OTHER = "cmzzzzzzzzzz0123456789abc";
let pass = 0;
const ok = (n: string) => { pass++; console.log("ok  " + n); };

type Call = { prefix: string; resource_type: string; type: string; cursor?: string };
function fake(handler?: (c: Call, n: number) => unknown) {
  const calls: Call[] = [];
  const folders: string[] = [];
  let n = 0;
  const client: CloudinaryAdminLike = {
    config: () => undefined,
    api: {
      delete_resources_by_prefix: async (prefix, o) => {
        const c: Call = { prefix, resource_type: String(o.resource_type), type: String(o.type), cursor: o.next_cursor as string | undefined };
        calls.push(c);
        const r = handler?.(c, n++);
        if (r instanceof Error) throw r;
        return (r as never) ?? { deleted: {}, partial: false };
      },
      sub_folders: async (p) => ({ folders: p === `agrosphere/${ID}` ? [{ path: `agrosphere/${ID}/products` }] : [] }),
      delete_folder: async (p) => { folders.push(p); return {}; },
    },
  };
  return { client, calls, folders };
}
const httpErr = (code: number) => Object.assign(new Error("x" + code), { http_code: code });
const opts = (client: CloudinaryAdminLike) => ({ client, sleep: async () => undefined, backoffMs: 0 });

// validation
for (const bad of ["", "agrosphere", "short", "agrosphere/", "../x", "CMABCDEFGHIJ0123456789XYZ", "cm abc", "invoices", "db", "c".repeat(40), "1mabcdefghij0123456789xyz", `${ID}/`, `${ID}/../x`]) {
  assert.equal(isValidTenantIdForPurge(bad), false, `accepted ${bad}`);
  assert.throws(() => tenantAssetPrefixes(bad));
  const f = fake();
  const r = await purgeTenantCloudinaryAssets(bad, opts(f.client));
  assert.equal(r.ok, false); assert.equal(f.calls.length, 0, "no API call for invalid id"); assert.equal(f.folders.length, 0);
}
assert.equal(isValidTenantIdForPurge(undefined), false);
assert.equal(isValidTenantIdForPurge(null), false);
ok("invalid/empty/short/odd ids rejected before any API call");

// prefix safety
{
  const f = fake();
  const r = await purgeTenantCloudinaryAssets(ID, opts(f.client));
  assert.equal(r.ok, true);
  const prefixes = new Set(f.calls.map((c) => c.prefix));
  assert.deepEqual([...prefixes].sort(), [`agrosphere/${ID}/`, `agrosphere/invoices/${ID}/`].sort());
  for (const p of prefixes) { assert.ok(p.endsWith("/")); assert.notEqual(p, "agrosphere/"); assert.ok(!p.includes(OTHER)); }
  assert.equal(f.calls.length, 2 * 3 * 3, "2 prefixes x 3 resource types x 3 delivery types");
  assert.deepEqual([...new Set(f.calls.map((c) => c.type))].sort(), ["authenticated", "private", "upload"]);
  assert.deepEqual([...new Set(f.calls.map((c) => c.resource_type))].sort(), ["image", "raw", "video"]);
  ok("only the tenant's two prefixes, ending with '/', all 9 type combos");
  assert.ok(f.folders.every((p) => p === `agrosphere/${ID}/products` || p === `agrosphere/${ID}` || p === `agrosphere/invoices/${ID}`));
  assert.ok(f.folders.indexOf(`agrosphere/${ID}/products`) < f.folders.indexOf(`agrosphere/${ID}`), "subfolder removed before parent");
  ok("folders: subfolders first, never agrosphere/ itself");
}

// pagination (next_cursor and partial)
{
  let step = 0;
  const f = fake((c) => {
    if (c.prefix === `agrosphere/${ID}/` && c.resource_type === "image" && c.type === "upload") {
      step++;
      if (step === 1) return { deleted: { a: "deleted", b: "deleted" }, partial: true, next_cursor: "c1" };
      if (step === 2) { assert.equal(c.cursor, "c1"); return { deleted: { c: "deleted" }, partial: true }; }
      return { deleted: { d: "deleted" }, partial: false };
    }
    return undefined;
  });
  const r = await purgeTenantCloudinaryAssets(ID, opts(f.client));
  assert.equal(r.deleted, 4);
  assert.equal(f.calls.filter((c) => c.resource_type === "image" && c.type === "upload" && c.prefix.endsWith(`${ID}/`) && !c.prefix.includes("invoices")).length, 3);
  ok("paginates over next_cursor/partial until none remain");
}

// retries with backoff on 420/429/5xx; success after
for (const code of [420, 429, 500, 503]) {
  let first = true;
  const sleeps: number[] = [];
  const f = fake(() => { if (first) { first = false; return httpErr(code); } return undefined; });
  const r = await purgeTenantCloudinaryAssets(ID, { client: f.client, sleep: async (ms) => { sleeps.push(ms); }, backoffMs: 10 });
  assert.equal(r.ok, true); assert.equal(r.retries, 1); assert.deepEqual(sleeps, [10]);
}
{
  const sleeps: number[] = [];
  let k = 0;
  const f = fake(() => (k++ < 3 ? httpErr(429) : undefined));
  const r = await purgeTenantCloudinaryAssets(ID, { client: f.client, sleep: async (ms) => { sleeps.push(ms); }, backoffMs: 10 });
  assert.deepEqual(sleeps, [10, 20, 40]); assert.equal(r.ok, true);
}
ok("retries 420/429/5xx with exponential backoff");

// non-retryable error is isolated, other combos still run, never throws
{
  const f = fake((c) => (c.resource_type === "video" && c.type === "private" ? httpErr(400) : undefined));
  const r = await purgeTenantCloudinaryAssets(ID, opts(f.client));
  assert.equal(r.ok, false); assert.equal(r.errors.length, 2); assert.equal(r.retries, 0);
  assert.equal(f.calls.length, 18, "all other combos still ran");
  ok("non-retryable error isolated (no retry, other combos continue, no throw)");
}
// retry exhaustion
{
  const f = fake((c) => (c.resource_type === "raw" && c.type === "upload" ? httpErr(503) : undefined));
  const r = await purgeTenantCloudinaryAssets(ID, opts(f.client));
  assert.equal(r.ok, false); assert.ok(r.retries >= 4); assert.ok(r.errors.every((e) => e.includes("503")));
  ok("retry exhaustion recorded as error, not thrown");
}
// hard iteration cap
{
  const f = fake(() => ({ deleted: { a: "deleted" }, partial: true, next_cursor: "again" }));
  const r = await purgeTenantCloudinaryAssets(ID, opts(f.client));
  assert.equal(r.ok, false); assert.ok(r.errors.some((e) => e.includes("page cap")));
  assert.ok(f.calls.length <= 18 * 50);
  ok("infinite pagination capped");
}
// folder failure never fails the purge
{
  const f = fake();
  f.client.api.delete_folder = async () => { throw httpErr(500); };
  f.client.api.sub_folders = async () => { throw httpErr(500); };
  const r = await purgeTenantCloudinaryAssets(ID, { client: f.client, sleep: async () => undefined, backoffMs: 0 });
  assert.equal(r.ok, true); assert.equal(r.foldersDeleted, 0);
  ok("folder deletion is best effort");
}
console.log(`tenant-cloudinary-purge unit: ${pass} groups passed`);
