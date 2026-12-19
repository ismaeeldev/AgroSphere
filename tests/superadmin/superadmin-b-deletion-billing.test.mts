// Audit B-07: billing is paused in the deletion window, resumed on restore; idempotent. Fake Stripe, no network/DB.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-deletion-billing.test.mts
import { setSubscriptionPaused } from "../../lib/billing/deletion-billing";

let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
function fake(sub: Record<string, unknown> | "missing") {
  const updates: unknown[] = [];
  return {
    updates,
    stripe: {
      subscriptions: {
        retrieve: async () => { if (sub === "missing") throw Object.assign(new Error("gone"), { code: "resource_missing" }); return sub; },
        update: async (_id: string, p: unknown) => { updates.push(p); return {}; },
      },
    } as never,
  };
}
const a = fake({ status: "active", pause_collection: null, latest_invoice: "in_1" });
check("active -> pause changes once with void behavior", (await setSubscriptionPaused(a.stripe, "sub_1", true)) === "changed" && JSON.stringify(a.updates) === JSON.stringify([{ pause_collection: { behavior: "void" } }]));
const b = fake({ status: "active", pause_collection: { behavior: "void" } });
check("already paused -> unchanged, no update (replay safe)", (await setSubscriptionPaused(b.stripe, "sub_1", true)) === "unchanged" && b.updates.length === 0);
const c = fake({ status: "active", pause_collection: { behavior: "void" } });
check("restore resumes (clears pause)", (await setSubscriptionPaused(c.stripe, "sub_1", false)) === "changed" && JSON.stringify(c.updates) === JSON.stringify([{ pause_collection: "" }]));
const d = fake({ status: "canceled", pause_collection: null });
check("cancelled subscription is a no-op", (await setSubscriptionPaused(d.stripe, "sub_1", true)) === "missing" && d.updates.length === 0);
const e = fake("missing");
check("unknown subscription is a no-op", (await setSubscriptionPaused(e.stripe, "sub_1", true)) === "missing");
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
