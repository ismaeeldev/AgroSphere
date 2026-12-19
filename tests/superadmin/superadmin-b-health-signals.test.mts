// Audit B: pure tests for tenant health signals + Connect classification + dependency probe timeouts. No DB/network.
import { buildHealthSignals } from "../../lib/tenant-health";
import { classifyConnect } from "../../lib/platform-system";
import { runProbe, withTimeout } from "../../lib/system-health";

let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
const base = { stripe: { stripeConnectAccountId: "acct", stripeOnboardingComplete: true, stripeDetailsSubmitted: true }, lastActive: new Date("2026-11-16"), openInvoices: 0, disputeRate: 0.001, paidOrders: 100, reserveTier: "standard", usage: null, now: new Date("2026-11-17") };
const get = (s: ReturnType<typeof buildHealthSignals>, l: string) => s.find((x) => x.label === l)!;
check("connect classification", classifyConnect({ stripeConnectAccountId: null, stripeOnboardingComplete: false, stripeDetailsSubmitted: false }) === "not_started" && classifyConnect({ stripeConnectAccountId: "a", stripeOnboardingComplete: false, stripeDetailsSubmitted: false }) === "incomplete" && classifyConnect({ stripeConnectAccountId: "a", stripeOnboardingComplete: false, stripeDetailsSubmitted: true }) === "restricted_or_deauthorized" && classifyConnect({ stripeConnectAccountId: "a", stripeOnboardingComplete: true, stripeDetailsSubmitted: true }) === "healthy");
check("deauthorized webhook marker is classified distinctly", classifyConnect({ stripeConnectAccountId: "a", stripeOnboardingComplete: false, stripeDetailsSubmitted: false, stripeDeauthorizedAt: new Date() }) === "deauthorized");
let s = buildHealthSignals(base);
check("healthy tenant: stripe ok, usage unknown (never fabricated)", get(s, "Stripe payouts").state === "ok" && get(s, "Usage counters").state === "unknown");
s = buildHealthSignals({ ...base, lastActive: undefined, openInvoices: null, disputeRate: null, paidOrders: 0, stripe: null });
check("failed sources are unknown, not ok", ["Stripe payouts", "Last active", "Platform invoices", "Dispute rate"].every((l) => get(s, l).state === "unknown"));
s = buildHealthSignals({ ...base, lastActive: new Date("2026-09-01"), disputeRate: 0.012, reserveTier: "high_risk", openInvoices: 2 });
check("dormant / high dispute / high-risk / open invoices flagged", get(s, "Last active").state === "warn" && get(s, "Dispute rate").state === "bad" && get(s, "Reserve tier").state === "bad" && get(s, "Platform invoices").state === "warn");
check("never active -> warn", get(buildHealthSignals({ ...base, lastActive: null }), "Last active").value === "Never");
s = buildHealthSignals({ ...base, usage: { staffSeats: { used: 6, cap: 6 }, aiChatMessages: { used: 85, cap: 100 }, diagnoses: { used: 1, cap: null }, storage: { usedBytes: 1048576, capBytes: 10485760 }, products: 4 } as never });
check("usage caps: full=bad, 85%=warn, uncapped=ok", get(s, "Staff seats").state === "bad" && get(s, "AI chat (period)").state === "warn" && get(s, "Diagnoses (period)").state === "ok" && get(s, "Storage").state === "ok");
// probes
check("unconfigured dependency is never ok", (await runProbe("redis", false, async () => "x")).status === "not_configured");
const slow = await runProbe("stripe", true, () => new Promise((r) => setTimeout(() => r("late"), 500)), 50);
check("hung probe times out as down, quickly", slow.status === "down" && /timeout/.test(slow.detail) && (slow.latencyMs ?? 9e9) < 400, JSON.stringify(slow));
check("throwing probe is reported down, not thrown", (await runProbe("database", true, async () => { throw new Error("ECONNRESET"); })).status === "down");
check("fast probe ok", (await runProbe("database", true, async () => "ok")).status === "ok");
let to = false; try { await withTimeout(new Promise(() => undefined), 20); } catch { to = true; }
check("withTimeout rejects", to);
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
