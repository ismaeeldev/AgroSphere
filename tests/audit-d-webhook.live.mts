// Audit D LIVE: /api/webhooks/stripe signature handling (stale timestamp, tampered body, duplicate, unknown type). Needs STRIPE_WEBHOOK_SECRET (env.local).
import crypto from "node:crypto";
const secret = process.env.STRIPE_WEBHOOK_SECRET!; const url = process.env.WH_URL ?? "http://localhost:3300/api/webhooks/stripe";
const sign = (body: string, t: number, s = secret) => `t=${t},v1=${crypto.createHmac("sha256", s).update(`${t}.${body}`).digest("hex")}`;
const post = async (body: string, sig: string) => { const r = await fetch(url, { method: "POST", headers: { "stripe-signature": sig, "content-type": "application/json" }, body, signal: AbortSignal.timeout(90000) }); return `${r.status} ${(await r.text()).slice(0, 100)}`; };
const now = Math.floor(Date.now() / 1000);
const evt = JSON.stringify({ id: "evt_auditd_" + now, object: "event", api_version: "2024-01-01", created: now, type: "audit.d.noop", data: { object: {} }, livemode: false });
console.log("valid unknown type    ->", await post(evt, sign(evt, now)));
console.log("duplicate same id     ->", await post(evt, sign(evt, now)));
console.log("stale ts (1h)         ->", await post(evt, sign(evt, now - 3600)));
console.log("future ts (+1h)       ->", await post(evt, sign(evt, now + 3600)));
console.log("tampered body         ->", await post(evt.replace("noop", "nope"), sign(evt, now)));
console.log("wrong secret          ->", await post(evt, sign(evt, now, "whsec_wrong")));
console.log("no v1                 ->", await post(evt, `t=${now}`));
console.log("garbage header        ->", await post(evt, "zzz"));
console.log("empty body            ->", await post("", sign("", now)));
console.log("huge body (2MB)       ->", await post("x".repeat(2_000_000), sign("x".repeat(2_000_000), now)));
