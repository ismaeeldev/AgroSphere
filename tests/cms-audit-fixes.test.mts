// Regression tests for the CMS audit (backend): each failed before its fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSafeAnnouncementLink, parsePolicyInput, resolveStoreNotice, EMPTY_POLICIES } from "../lib/store-policies/shared";
import { purgeTargetFor } from "../lib/case-studies/service";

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
