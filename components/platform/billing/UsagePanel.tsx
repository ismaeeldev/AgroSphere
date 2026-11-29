"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { Label } from "@/components/ui/label";
import type { TenantUsage } from "@/lib/billing/metering";
import { money } from "./BillingOverviewView";
import { InvoiceHistory } from "./InvoiceHistory";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { RetryButton } from "./RetryButton";

// Module 13.1 - per-tenant usage drill-down. Reads /api/super-admin/billing/usage/[tenantId] (bounded SQL aggregates).
type Wire = Omit<TenantUsage, "period"> & { period: { start: string; end: string } };

const cap = (c: number | null) => (c === null ? "no cap" : c.toLocaleString("en-US"));
const gb = (b: number) => `${(Number.isFinite(b) ? b / 1024 ** 3 : 0).toFixed(2)} GB`;
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const RESET_NOTE = (n: number) => `Resets in ${days(n)}, on their billing anniversary`;

export function UsageView({ u }: { u: Wire }) {
  const rows: [string, string, string][] = [
    ["AI chat messages (this period)", `${u.aiChatMessages.used.toLocaleString("en-US")} of ${cap(u.aiChatMessages.cap)}`, RESET_NOTE(u.resetsInDays)],
    ["Diagnosis requests (this period)", `${u.diagnoses.used.toLocaleString("en-US")} of ${cap(u.diagnoses.cap)}`, RESET_NOTE(u.resetsInDays)],
    ["Staff seats", `${u.staffSeats.used.toLocaleString("en-US")} of ${cap(u.staffSeats.cap)}`, "Running total"],
    ["Products", u.products.toLocaleString("en-US"), "Running total"],
    ["Storage", `${gb(u.storage.usedBytes)} of ${u.storage.capBytes === null ? "no cap" : gb(u.storage.capBytes)}`, "Running total"],
    ["Stripe fee pass-through (this period)", money(u.stripeFees.periodMinor), u.isDemo ? "Demo tenant: excluded" : "Stripe's fee at cost, not AgroSphere revenue"],
    ["Stripe fee pass-through (lifetime)", money(u.stripeFees.lifetimeMinor), u.isDemo ? "Demo tenant: excluded" : "Stripe's fee at cost, not AgroSphere revenue"],
  ];
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {rows.map(([k, v, note]) => (
        <div key={k} className="rounded-lg border p-3">
          <dt className="text-sm text-muted-foreground">{k}</dt>
          <dd className="text-lg font-semibold tabular-nums">{v}</dd>
          <dd className="text-xs text-muted-foreground">{note}</dd>
        </div>
      ))}
    </dl>
  );
}

export function UsagePanel({ tenants, initialTenantId }: { tenants: { id: string; name: string }[]; initialTenantId?: string }) {
  const startId = initialTenantId && tenants.some((t) => t.id === initialTenantId) ? initialTenantId : "";
  const [id, setId] = useState(startId);
  const seq = useRef(0);
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "error" } | { kind: "ok"; u: Wire }>(startId ? { kind: "loading" } : { kind: "idle" });
  const run = useCallback((tenantId: string) => {
    const mine = ++seq.current; // a slow response for a previously selected tenant must not overwrite the current one
    fetch(`/api/super-admin/billing/usage/${encodeURIComponent(tenantId)}`)
      .then((r) => { if (handleSessionExpired(r.status)) return Promise.reject(new Error("expired")); return r.ok ? r.json() : Promise.reject(new Error("usage")); })
      .then((u: Wire) => { if (mine === seq.current) setState({ kind: "ok", u }); })
      .catch(() => { if (mine === seq.current) setState({ kind: "error" }); });
  }, []);
  const load = useCallback((tenantId: string) => {
    if (!tenantId) { seq.current++; return setState({ kind: "idle" }); }
    setState({ kind: "loading" });
    run(tenantId);
  }, [run]);
  useEffect(() => { if (startId) run(startId); }, [startId, run]);
  return (
    <section aria-labelledby="usage-h" className="flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-2xs">
      <div className="flex flex-col gap-1">
        <h2 id="usage-h" className="font-heading text-base font-semibold">Usage metering</h2>
        <p className="text-xs text-muted-foreground">Inspect per-tenant quota consumption, Stripe fee pass-through and invoice history.</p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="usage-tenant">Tenant</Label>
        <NativeSelect id="usage-tenant" wrapperClassName="w-full max-w-sm" value={id} onChange={(e) => { setId(e.target.value); load(e.target.value); }}>
          <option value="">Select a tenant</option>
          {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </NativeSelect>
      </div>
      {state.kind === "idle" && <p className="text-sm text-muted-foreground">{tenants.length === 0 ? "No active or suspended tenants to show." : "Select a tenant to see its usage and invoice history."}</p>}
      {state.kind === "loading" && (
        <div className="grid gap-3 sm:grid-cols-2" role="status" aria-busy="true" aria-label="Loading usage">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-[5.25rem] animate-pulse rounded-lg border bg-muted/60 p-3 motion-reduce:animate-none" />
          ))}
        </div>
      )}
      {state.kind === "error" && (
        <div className="flex flex-col items-start gap-2" role="alert">
          <p className="text-sm text-destructive">Could not load usage for this tenant. Try again.</p>
          <RetryButton onRetry={() => load(id)} />
        </div>
      )}
      {state.kind === "ok" && <UsageView u={state.u} />}
      {id && <InvoiceHistory key={id} tenantId={id} />}
    </section>
  );
}
