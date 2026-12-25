// F-101 + F-103 guard: signup submit answers success for the applicant's own pending row (lost-response retry),
// does not leak another applicant's row, and reports a rejected applicant email.
// Static guard (reads the route source). A live double-submit check is listed as NOT TESTED in the register.
// Run: npx tsx tests/tenant-rbac/fr-f101-submit-idempotent.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const src = readFileSync("app/api/get-started/submit/route.ts", "utf8");
check("unique-conflict branch looks up the existing tenant by subdomain", /findUnique\(\{ where: \{ subdomain \}/.test(src));
check("retry only succeeds for a PENDING row", /mine\.status === "pending"/.test(src));
check("retry only succeeds for the SAME owner email (case-insensitive)", /toLowerCase\(\) === ownerEmail\.toLowerCase\(\)/.test(src));
check("retry returns ok + status link and flags alreadySubmitted", /alreadySubmitted: true/.test(src));
check("another applicant's row still gets the 409 subdomain_taken", /This subdomain was just taken/.test(src));
check("applicant email uses the throwing sender", /sendEmailOrThrow\(\{\s*[\s\S]{0,40}to: ownerEmail/.test(src));
check("no bare resend.emails.send left in the route", !/resend\.emails\.send\(/.test(src));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
