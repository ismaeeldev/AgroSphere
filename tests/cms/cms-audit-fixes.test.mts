// Regression tests for the CMS audit (backend): each failed before its fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSafeAnnouncementLink, parsePolicyInput, resolveStoreNotice, EMPTY_POLICIES } from "../../lib/store-policies/shared";
import { purgeTargetFor } from "../../lib/case-studies/service";

const T = "tenant123", CLOUD = "democloud";
const u = (folder: string) => `https://res.cloudinary.com/${CLOUD}/image/upload/v1700000000/agrosphere/${T}/${folder}/abc123.webp`;

test("announcement link: tab / newline / space tricks are refused (a tab inside '/\t/evil.com' is deleted by browsers -> '//evil.com')", () => {
  for (const bad of ["/\t/evil.com", "/\n/evil.com", "/ /evil.com", "//evil.com", "/a\b", "javascript:alert(1)", "https://a.com/\t", "data:text/html,x"]) assert.equal(isSafeAnnouncementLink(bad), false, JSON.stringify(bad));
  for (const good of ["/products", "/products?x=1#top", "https://example.com/offers"]) assert.equal(isSafeAnnouncementLink(good), true, good);
});

test("announcement 'Ends on' date picker value runs through the END of that day, not its start", () => {
  const r = parsePolicyInput({ ...EMPTY_POLICIES, announcementText: "Sale", announcementEndsAt: "2026-12-31" });
  assert.ok(r.ok);
  const endsAt = (r as { ok: true; data: { announcementEndsAt: string } }).data.announcementEndsAt;
  assert.equal(endsAt, "2026-12-31T23:59:59.999Z");
  const notice = (when: string) => resolveStoreNotice({ announcementText: "Sale", announcementLink: null, announcementEndsAt: endsAt, storeClosedMessage: null }, new Date(when));
  assert.ok(notice("2026-12-31T12:00:00Z"), "still showing at noon on the end date");
  assert.equal(notice("2027-01-01T00:00:01Z"), null, "gone once the date has passed");
});

test("a full ISO timestamp is kept exactly as given", () => {
  const r = parsePolicyInput({ ...EMPTY_POLICIES, announcementText: "Sale", announcementEndsAt: "2026-12-31T10:00:00.000Z" });
  assert.ok(r.ok);
  assert.equal((r as { ok: true; data: { announcementEndsAt: string } }).data.announcementEndsAt, "2026-12-31T10:00:00.000Z");
});

test("purge only touches files the CMS uploaded: product/category/officer/label images are never destroyed", () => {
  assert.equal(purgeTargetFor(u("cms"), T, CLOUD), `agrosphere/${T}/cms/abc123`);
  assert.equal(purgeTargetFor(u("case-studies"), T, CLOUD), `agrosphere/${T}/case-studies/abc123`);
  for (const f of ["products", "categories", "officers", "labels"]) assert.equal(purgeTargetFor(u(f), T, CLOUD), null, f);
});

test("purge refuses another tenant's, another cloud's and malformed URLs", () => {
  assert.equal(purgeTargetFor(u("cms").replace(T, "othertenant"), T, CLOUD), null);
  assert.equal(purgeTargetFor(u("cms"), T, "someoneelse"), null);
  assert.equal(purgeTargetFor("http://res.cloudinary.com/democloud/image/upload/agrosphere/tenant123/cms/a.png", T, CLOUD), null);
  assert.equal(purgeTargetFor("not a url", T, CLOUD), null);
  assert.equal(purgeTargetFor(null, T, CLOUD), null);
  assert.equal(purgeTargetFor(u("cms"), T, ""), null);
});

test("'Ends on' is the end of that day in the STORE's timezone (not UTC)", () => {
  const at = (tz: string) => {
    const r = parsePolicyInput({ ...EMPTY_POLICIES, announcementText: "Sale", announcementEndsAt: "2026-12-31" }, tz);
    assert.ok(r.ok);
    return (r as { ok: true; data: { announcementEndsAt: string } }).data.announcementEndsAt;
  };
  assert.equal(at("UTC"), "2026-12-31T23:59:59.999Z");
  assert.equal(at("Asia/Karachi"), "2026-12-31T18:59:59.999Z");
  assert.equal(at("Africa/Nairobi"), "2026-12-31T20:59:59.999Z");
  assert.equal(at("America/Los_Angeles"), "2027-01-01T07:59:59.999Z");
  assert.equal(at("Pacific/Auckland"), "2026-12-31T10:59:59.999Z");
});

test("section image alt text: validated, capped, only kept together with an image", async () => {
  const { parseSectionInput, getSectionSpec, IMAGE_ALT_MAX } = await import("../../lib/cms/shared");
  const spec = getSectionSpec("home", "hero")!;
  const base = { headline: "H", subheadline: "", fields: {}, lists: {} };
  const own = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME ?? "demo"}/image/upload/v1/agrosphere/t1/cms/a.png`;
  const ok = parseSectionInput(spec, { ...base, imageUrl: own, imageAlt: "  Maize field at dawn " }, [], "t1");
  assert.ok(ok.ok && ok.imageAlt === "Maize field at dawn");
  const long = parseSectionInput(spec, { ...base, imageUrl: own, imageAlt: "x".repeat(IMAGE_ALT_MAX + 1) }, [], "t1");
  assert.ok(!long.ok && long.errors.imageAlt);
  const orphan = parseSectionInput(spec, { ...base, imageUrl: null, imageAlt: "no image" }, [], "t1");
  assert.ok(orphan.ok && orphan.imageAlt === null);
  const bad = parseSectionInput(spec, { ...base, imageUrl: own, imageAlt: 42 }, [], "t1");
  assert.ok(!bad.ok && bad.errors.imageAlt);
});

test("version helpers: refuse only a present, different version", async () => {
  const { assertFresh, versionOfDate, hashVersion, StaleEditError } = await import("../../lib/cms/concurrency");
  assert.doesNotThrow(() => assertFresh(undefined, "v1"));
  assert.doesNotThrow(() => assertFresh(null, "v1"));
  assert.doesNotThrow(() => assertFresh("v1", "v1"));
  assert.throws(() => assertFresh("v0", "v1"), StaleEditError);
  assert.throws(() => assertFresh(123, "v1"), StaleEditError);
  assert.equal(versionOfDate(null), "none");
  assert.equal(versionOfDate(new Date("2026-01-01T00:00:00Z")), "2026-01-01T00:00:00.000Z");
  assert.equal(hashVersion({ a: 1 }), hashVersion({ a: 1 }));
  assert.notEqual(hashVersion({ a: 1 }), hashVersion({ a: 2 }));
});
