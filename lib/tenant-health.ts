import type { HealthSignal } from "@/components/platform/ui/TenantHealthCard";
import { classifyConnect } from "@/lib/platform-system";
import type { TenantUsage } from "@/lib/billing/metering";

// Audit B task 5: tenant detail usage + health signals. Pure builder (unit-tested); every signal that cannot be measured is "unknown",
// never a fabricated "ok".
export interface HealthInput {
  usage: TenantUsage | null;
  stripe: { stripeConnectAccountId: string | null; stripeOnboardingComplete: boolean; stripeDetailsSubmitted: boolean; stripeDeauthorizedAt?: Date | null } | null;
  lastActive: Date | null | undefined; // undefined = query failed
  dormantDays?: number;
  openInvoices: number | null;
  disputeRate: number | null;
  paidOrders: number;
  reserveTier: string;
  now?: Date;
}

const pct = (used: number, cap: number | null) => (cap === null || cap <= 0 ? null : used / cap);
const capSignal = (label: string, used: number, cap: number | null, fmt = (n: number) => String(n)): HealthSignal => {
  const p = pct(used, cap);
  return { label, value: cap === null ? `${fmt(used)} (no cap)` : `${fmt(used)} of ${fmt(cap)}`, state: p === null ? "ok" : p >= 1 ? "bad" : p >= 0.8 ? "warn" : "ok" };
};

export function buildHealthSignals(i: HealthInput): HealthSignal[] {
  const now = i.now ?? new Date();
  const s: HealthSignal[] = [];
  if (i.stripe) {
    const c = classifyConnect(i.stripe);
    s.push({ label: "Stripe payouts", value: { healthy: "Connected", not_started: "Not started", incomplete: "Onboarding incomplete", restricted_or_deauthorized: "Restricted by Stripe", deauthorized: "Disconnected (deauthorized)" }[c], state: c === "healthy" ? "ok" : c === "restricted_or_deauthorized" || c === "deauthorized" ? "bad" : "warn" });
  } else s.push({ label: "Stripe payouts", value: "Unavailable", state: "unknown" });
  if (i.lastActive === undefined) s.push({ label: "Last active", value: "Unavailable", state: "unknown" });
  else if (i.lastActive === null) s.push({ label: "Last active", value: "Never", state: "warn" });
  else {
    const days = Math.floor((now.getTime() - i.lastActive.getTime()) / 86_400_000);
    s.push({ label: "Last active", value: days <= 0 ? "Today" : `${days} day${days === 1 ? "" : "s"} ago`, state: days > (i.dormantDays ?? 30) ? "warn" : "ok" });
  }
  s.push(i.openInvoices === null ? { label: "Platform invoices", value: "Unavailable", state: "unknown" } : { label: "Platform invoices", value: i.openInvoices === 0 ? "None overdue" : `${i.openInvoices} open`, state: i.openInvoices === 0 ? "ok" : "warn" });
  s.push(i.disputeRate === null ? { label: "Dispute rate", value: i.paidOrders === 0 ? "No paid orders" : "Unavailable", state: "unknown" } : { label: "Dispute rate", value: `${(i.disputeRate * 100).toFixed(2)}%`, state: i.disputeRate >= 0.01 ? "bad" : i.disputeRate >= 0.0075 ? "warn" : "ok" });
  s.push({ label: "Reserve tier", value: i.reserveTier.replace("_", " "), state: i.reserveTier === "high_risk" ? "bad" : i.reserveTier === "elevated" ? "warn" : "ok" });
  if (i.usage) {
    const u = i.usage;
    s.push(capSignal("Staff seats", u.staffSeats.used, u.staffSeats.cap));
    s.push(capSignal("AI chat (period)", u.aiChatMessages.used, u.aiChatMessages.cap));
    s.push(capSignal("Diagnoses (period)", u.diagnoses.used, u.diagnoses.cap));
    s.push(capSignal("Storage", u.storage.usedBytes, u.storage.capBytes, (n) => `${(n / 1048576).toFixed(1)} MB`));
    s.push({ label: "Active products", value: String(u.products), state: "ok" });
  } else s.push({ label: "Usage counters", value: "Unavailable", state: "unknown" });
  return s;
}
