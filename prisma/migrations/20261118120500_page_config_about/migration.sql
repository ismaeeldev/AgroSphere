-- SF3: the About page (CMS pageKey 'about', toggle-eligible). Widens the PageConfig whitelist CHECKs. Additive and reversible.
ALTER TABLE "PageConfig" DROP CONSTRAINT "PageConfig_pageKey_known";
ALTER TABLE "PageConfig" DROP CONSTRAINT "PageConfig_core_pages_always_enabled";
ALTER TABLE "PageConfig" ADD CONSTRAINT "PageConfig_pageKey_known"
  CHECK ("pageKey" IN ('home','products','case-studies','nearby-help','precision-dose','cart','profile','about'));
ALTER TABLE "PageConfig" ADD CONSTRAINT "PageConfig_core_pages_always_enabled"
  CHECK ("isEnabled" OR "pageKey" IN ('case-studies','nearby-help','precision-dose','about'));
