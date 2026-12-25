// Module 15.6 - static code-side Stripe readiness (no network). Exit 1 on any FAIL.   npx tsx scripts/checks/check-stripe-readiness.mts
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { parseRegistry, split } from "../payments/list-stripe-webhook-events.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const rd = (p: string) => readFileSync(path.join(root, p), "utf8");
const res: [string, boolean, string][] = [];
const chk = (id: string, ok: boolean, d: string) => res.push([id, ok, d]);

const router = rd("lib/stripe/webhook-router.ts");
const rows = parseRegistry(router);
const { platform, connect } = split(rows);
chk("registry-nonempty", rows.length >= 9, `${rows.length} events registered`);
const imports = new Set([...router.matchAll(/import \{ ([\w, ]+) \} from "\.\/handlers\/([\w-]+)"/g)].flatMap((m) => m[1].split(",").map((s) => s.trim())));
chk("registry-handlers-imported", rows.every((r) => imports.has(r.handler)), "every registered handler is imported from lib/stripe/handlers");
chk("handler-files-exist", [...router.matchAll(/from "\.\/handlers\/([\w-]+)"/g)].every((m) => existsSync(path.join(root, `lib/stripe/handlers/${m[1]}.ts`))), "all handler modules exist");
const handled = new Set<string>();
for (const f of readdirSync(path.join(root, "lib/stripe/handlers")))
  for (const m of rd(`lib/stripe/handlers/${f}`).matchAll(/["'`]((?:checkout\.session|charge|account|invoice|payment_intent)\.[a-z_.]+)["'`]/g)) handled.add(m[1]);
const missing = [...handled].filter((e) => !rows.some((r) => r.event === e));
chk("registry-covers-handled-events", missing.length === 0, missing.length ? `handled but unregistered: ${missing.join(", ")}` : `${handled.size} event names referenced in handlers, all registered`);
chk("two-endpoints-split", connect.length >= 1 && platform.length >= 1, `platform ${platform.length}, connect ${connect.length}`);
const wh = rd("lib/stripe/webhook.ts");
chk("both-secrets-read", wh.includes("STRIPE_WEBHOOK_SECRET") && wh.includes("STRIPE_CONNECT_WEBHOOK_SECRET"), "webhook.ts verifies with both secrets");
chk("signature-verified", /constructEvent/.test(wh), "constructEvent (signature check) used");
chk("live-mode-guard", /NODE_ENV === "production" && .*STRIPE_ALLOW_LIVE === "true"/.test(rd("lib/stripe/client.ts")), "sk_live_ needs NODE_ENV=production AND STRIPE_ALLOW_LIVE=true");
const tr = rd("lib/checkout/take-rate.ts");
chk("fee-passthrough", /estimateStripeFeeMinor/.test(tr) && /application_fee_amount/.test(tr) && !/TAKE_RATE/.test(tr) && /DEFAULT_STRIPE_FEE_PERCENT = 2.9/.test(rd("lib/payments/stripe-fee.ts")), "application_fee_amount = Stripe fee estimate (no take rate)");

const hard: string[] = [];
(function walk(d: string) {
  for (const e of readdirSync(d)) {
    if (["node_modules", ".next", ".git", "generated"].includes(e)) continue;
    const p = path.join(d, e);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx|mts|json)$/.test(e) && !/\.test\./.test(e) && statSync(p).size < 2e6) {
      if (/\b[sr]k_(live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9]{16,}|\bpk_(live|test)_[A-Za-z0-9]{16,}/.test(readFileSync(p, "utf8"))) hard.push(path.relative(root, p).replace(/\\/g, "/"));
    }
  }
})(root);
chk("no-hardcoded-stripe-keys", hard.length === 0, hard.length ? `key-looking literals in: ${hard.join(", ")}` : "no sk_/rk_/pk_/whsec_ literals in source");
const ex = existsSync(path.join(root, ".env.example")) ? rd(".env.example") : "";
chk("env-example-placeholders", !/(sk|pk)_live_[A-Za-z0-9]/.test(ex) && ex.includes("STRIPE_CONNECT_WEBHOOK_SECRET") && ex.includes("STRIPE_ALLOW_LIVE"), ".env.example lists both secrets + STRIPE_ALLOW_LIVE, no live keys");

for (const [id, ok, d] of res) console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(30)} ${d}`);
const bad = res.filter((r) => !r[1]).length;
console.log(`\n${res.length - bad}/${res.length} passed`);
process.exit(bad ? 1 : 0);
