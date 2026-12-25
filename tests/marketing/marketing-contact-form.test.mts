// Contact / demo form validation (no server). Client schema must stay inside the API schema bounds, including the demo topic prefix.
// Run: npx tsx tests/marketing/marketing-contact-form.test.mts
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..", "..");
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => (c ? pass++ : fails.push(m));

const { contactSchema } = await import(pathToFileURL(path.join(root, "components/marketing/ContactForm.tsx")).href);
const base = { name: "Jo Farmer", company: "", email: "jo@example.com", message: "I would like a walkthrough." };
ok(contactSchema.safeParse(base).success, "valid input rejected");
ok(!contactSchema.safeParse({ ...base, name: "J" }).success, "1-char name accepted");
ok(!contactSchema.safeParse({ ...base, email: "nope" }).success, "bad email accepted");
ok(!contactSchema.safeParse({ ...base, message: "short" }).success, "short message accepted");
ok(contactSchema.safeParse({ ...base, message: "x".repeat(1980) }).success, "1980-char message rejected");
ok(!contactSchema.safeParse({ ...base, message: "x".repeat(1981) }).success, "1981-char message accepted (topic prefix would overflow API 2000 cap)");
const prefixed = `[Demo request] ${"x".repeat(1980)}`;
ok(prefixed.length <= 2000, "topic prefix + max message exceeds the API 2000 cap");
const api = readFileSync(path.join(root, "app/api/contact/route.ts"), "utf8");
ok(/message: z\.string\(\)\.trim\(\)\.min\(10\)\.max\(2000\)/.test(api), "API message bounds changed; update client MAX_USER_MESSAGE");
ok(/rateLimitedResponse/.test(api) && /turnstileToken/.test(api), "API lost rate limit / turnstile");

console.log(`marketing-contact-form: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log("  FAIL", f); process.exit(1); }
