// F-022 regression: contact-form emails must go through the throwing sender, so a Resend { error } is reported.
// Run: npx tsx tests/marketing/fr-f022-contact-send.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const src = readFileSync("app/api/contact/route.ts", "utf8");
check("contact route uses sendEmailOrThrow", /sendEmailOrThrow\(\{/.test(src));
check("contact route has no bare resend.emails.send", !/resend\.emails\.send\(/.test(src));
check("owner send refuses when no inbox is configured", /platform_inbox_not_configured/.test(src));
check("visitor acknowledgement still non-fatal (logged, not thrown)", /Failed to send enquiry acknowledgement/.test(src));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
