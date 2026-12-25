// F-010/F-1665/F-1737/F-1738/F-1739/F-1741/F-2433/F-2720/F-012: the default legal text carries the standard clauses, is valid Markdown for the Super Admin editor and has no placeholders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LEGAL_DEFAULTS } from "../../prisma/seed/legal-default-text";
import { validateLegalMarkdown } from "../../lib/platform-settings/marketing";
test("documents are valid and have no placeholders", () => {
  for (const t of ["terms", "privacy", "dpa"] as const) {
    const r = validateLegalMarkdown(LEGAL_DEFAULTS[t]);
    assert.ok(r.ok, `${t}: ${!r.ok ? r.message : ""}`);
    assert.ok(!/\[(operator|company|address|insert|your)[^\]]*\]/i.test(LEGAL_DEFAULTS[t]), `${t} has a placeholder`);
  }
});
test("standard clauses are present", () => {
  const terms = LEGAL_DEFAULTS.terms, privacy = LEGAL_DEFAULTS.privacy;
  assert.ok(/seller and merchant of record/i.test(terms) && /software provider/i.test(terms), "merchant of record");
  assert.ok(/tenant bears refunds, disputes, chargebacks/i.test(terms) && /negative balance/i.test(terms) && /recover amounts/i.test(terms), "refunds and chargebacks");
  assert.ok(/banned or restricted in the place of sale/i.test(terms) && /Report abuse/i.test(terms) && /48 hours/.test(terms), "acceptable use and takedown");
  assert.ok(/indemnif/i.test(terms) && /limitation of liability/i.test(terms), "indemnity and liability");
  assert.ok(/Invoices, credit notes and tax records/.test(privacy) && /even if you ask us to erase/.test(privacy), "tax-record retention vs erasure");
  assert.ok(/anonymous visitor identifier/.test(privacy) && /Turnstile/.test(privacy), "cookie and vendor disclosure");
});
