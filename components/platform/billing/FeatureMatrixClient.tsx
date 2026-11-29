"use client";

import { stepUpFetch } from "@/components/platform/step-up";
import { TABLE_ROW } from "@/components/shared/table-styles";
import { useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Module 13.1 - Feature Gating Matrix editor + plan list prices (platform_owner only; every write is re-validated server-side).
type Tier = "startup" | "standard" | "business";
const TIERS: Tier[] = ["startup", "standard", "business"];
const TIER_LABEL: Record<Tier, string> = { startup: "Startup", standard: "Standard", business: "Business" };

export interface MatrixRow {
  key: string;
  label: string;
  kind: "module" | "limit";
  unit?: string;
  core?: boolean;
  cells: Record<Tier, { enabled: boolean; numericLimit: number | null }>;
}

type Cells = MatrixRow["cells"];

export function FeatureMatrixClient({ rows, prices }: { rows: MatrixRow[]; prices: Record<Tier, number> }) {
  const [baseline, setBaseline] = useState<Record<string, Cells>>(() => Object.fromEntries(rows.map((r) => [r.key, r.cells])));
  const [draft, setDraft] = useState<Record<string, Cells>>(() => Object.fromEntries(rows.map((r) => [r.key, structuredClone(r.cells)])));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const labelOf = useMemo(() => new Map(rows.map((r) => [r.key, r.label])), [rows]);
  const kindOf = useMemo(() => new Map(rows.map((r) => [r.key, r.kind])), [rows]);
  const describe = (key: string, c: { enabled: boolean; numericLimit: number | null }) => (kindOf.get(key) === "limit" ? (c.numericLimit === null ? "no cap" : String(c.numericLimit)) : c.enabled ? "on" : "off");

  const changes = useMemo(() => {
    const out: { tier: Tier; featureKey: string; enabled: boolean; numericLimit: number | null; before: { enabled: boolean; numericLimit: number | null } }[] = [];
    for (const r of rows) for (const t of TIERS) {
      const a = baseline[r.key][t];
      const b = draft[r.key][t];
      if (a.enabled !== b.enabled || a.numericLimit !== b.numericLimit) out.push({ tier: t, featureKey: r.key, enabled: b.enabled, numericLimit: b.numericLimit, before: a });
    }
    return out;
  }, [rows, baseline, draft]);

  const invalidCells = useMemo(() => rows.some((r) => r.kind === "limit" && TIERS.some((t) => { const v = draft[r.key][t].numericLimit; return v !== null && (!Number.isInteger(v) || v < 0); })), [rows, draft]);

  const setCell = (key: string, t: Tier, patch: Partial<Cells[Tier]>) => setDraft((d) => ({ ...d, [key]: { ...d[key], [t]: { ...d[key][t], ...patch } } }));

  async function save() {
    if (busy) return;
    setBusy(true);
    setErrors([]);
    setDone(null);
    try {
      const res = await stepUpFetch("/api/super-admin/billing/features", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ edits: changes }) });
      const j = await res.json().catch(() => null);
      if (!res.ok) {
        if (handleSessionExpired(res.status)) return;
        const errs: string[] = Array.isArray(j?.errors) && j.errors.length ? j.errors : [j?.message ?? "Could not save the feature matrix."];
        setErrors(errs);
        toast.error(errs[0]);
        return;
      }
      setBaseline(structuredClone(draft));
      const cnt = Number(j?.changed ?? changes.length);
      const what = `${cnt} ${cnt === 1 ? "change" : "changes"}`;
      setDone(`${what} saved and live for the next plan check.`);
      toast.success(`${what} saved. Live for the next plan check.`);
      setOpen(false);
    } catch {
      setErrors(["Could not reach the server. Try again."]);
      toast.error("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const section = (kind: "module" | "limit", title: string) => (
    <section aria-labelledby={`sec-${kind}`} className="flex flex-col gap-2">
      <h2 id={`sec-${kind}`} className="font-heading text-base font-semibold">{title}</h2>
      <div className="relative overflow-x-auto rounded-xl border bg-card shadow-xs">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">{title} by plan</caption>
          <thead className="bg-muted/60 text-start text-xs font-semibold tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-muted px-3 py-2 text-start font-medium">Feature</th>
              {TIERS.map((t) => <th key={t} scope="col" className="px-3 py-2 text-start font-medium">{TIER_LABEL[t]}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.filter((r) => r.kind === kind).map((r) => (
              <tr key={r.key} className={TABLE_ROW}>
                <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-2 text-start font-normal">{r.label}{r.core && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Core, always on</span>}</th>
                {TIERS.map((t) => {
                  const c = draft[r.key][t];
                  return (
                    <td key={t} className="px-3 py-2 text-start">
                      {kind === "module" ? (
                        <span className="inline-flex min-h-11 items-center" title={r.core ? "Core feature, always on" : undefined}>
                          <Switch checked={c.enabled} disabled={r.core} onCheckedChange={(v) => { setDone(null); setCell(r.key, t, { enabled: Boolean(v) }); }} aria-label={`${r.label} on ${TIER_LABEL[t]}`} />
                        </span>
                      ) : (
                        <Input
                          type="number" inputMode="numeric" min={0} step={1} className="min-h-11 w-28" placeholder="No cap"
                          value={c.numericLimit ?? ""}
                          onChange={(e) => { setDone(null); setCell(r.key, t, { numericLimit: e.target.value === "" ? null : Number(e.target.value) }); }}
                          aria-invalid={c.numericLimit !== null && (!Number.isInteger(c.numericLimit) || c.numericLimit < 0)}
                          aria-label={`${r.label} on ${TIER_LABEL[t]}${r.unit ? ` (${r.unit})` : ""}`}
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <div className="flex flex-col gap-6">
      <UnsavedChangesGuard dirty={changes.length > 0} />
      {section("module", "Module Availability")}
      {section("limit", "Plan Limits")}
      <p className="text-sm text-muted-foreground">Lowering a limit never removes data already stored; it only blocks new usage beyond the cap. Core features cannot be switched off. Leave a limit empty for no cap.</p>
      {invalidCells && <p className="text-sm text-destructive" role="alert">Limits must be whole numbers of 0 or more.</p>}
      {errors.length > 0 && !open && <ul className="text-sm text-destructive" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {done && <p className="text-sm text-foreground" role="status">{done}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" className="min-h-11" disabled={changes.length === 0 || invalidCells} onClick={() => { setErrors([]); setOpen(true); }}>
          {changes.length === 0 ? "Review changes" : `Review ${changes.length} ${changes.length === 1 ? "change" : "changes"}`}
        </Button>
        {changes.length > 0 && (
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setDraft(Object.fromEntries(rows.map((r) => [r.key, structuredClone(baseline[r.key])]))); setErrors([]); }}>
            Discard changes
          </Button>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apply these changes?</DialogTitle>
            <DialogDescription>They take effect for every tenant on the next plan check.</DialogDescription>
          </DialogHeader>
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto break-words text-sm">
            {changes.map((c) => (
              <li key={`${c.tier}${c.featureKey}`}>{TIER_LABEL[c.tier]}: {labelOf.get(c.featureKey) ?? "Unknown feature"}, {describe(c.featureKey, c.before)} to {describe(c.featureKey, c)}</li>
            ))}
          </ul>
          {errors.length > 0 && <ul className="text-sm text-destructive" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" className="min-h-11" disabled={busy} onClick={save}>{busy ? "Saving…" : "Confirm changes"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PlanPrices initial={prices} />
    </div>
  );
}

function PlanPrices({ initial }: { initial: Record<Tier, number> }) {
  const [saved, setSaved] = useState(initial);
  const [vals, setVals] = useState<Record<Tier, string>>({ startup: String(initial.startup / 100), standard: String(initial.standard / 100), business: String(initial.business / 100) });
  const [pending, setPending] = useState<{ tier: Tier; minor: number; grandfathered: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState<Tier | null>(null);

  async function review(tier: Tier) {
    if (busy || checking) return;
    setError(null);
    const minor = Math.round(Number(vals[tier]) * 100);
    if (!Number.isFinite(minor) || minor < 100 || minor > 1_000_000 || minor === saved[tier]) return setError(`Enter a new ${TIER_LABEL[tier]} price between $1.00 and $10,000.00 that differs from the current price.`);
    setChecking(tier);
    const res = await fetch(`/api/super-admin/billing/plans/${tier}?priceMinor=${minor}`).catch(() => null);
    setChecking(null);
    if (res && handleSessionExpired(res.status)) return;
    const j = res && res.ok ? await res.json().catch(() => null) : null;
    if (!j) { const m = "Could not check how many tenants are grandfathered."; setError(m); toast.error(m); return; }
    setPending({ tier, minor, grandfathered: Number.isFinite(j.grandfathered) ? j.grandfathered : 0 });
  }

  async function confirm() {
    if (!pending || busy) return;
    setBusy(true);
    setError(null);
    const res = await stepUpFetch(`/api/super-admin/billing/plans/${pending.tier}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listPriceMinor: pending.minor, expectedBeforeMinor: saved[pending.tier] }) }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) {
      if (res && handleSessionExpired(res.status)) return;
      const j = res ? await res.json().catch(() => null) : null;
      const m = j?.message ?? "Could not save the price.";
      setError(m);
      toast.error(m);
      return;
    }
    setSaved((s) => ({ ...s, [pending.tier]: pending.minor }));
    toast.success(`${TIER_LABEL[pending.tier]} price set to $${(pending.minor / 100).toFixed(2)}. Live on the public pricing page within a minute.`);
    setPending(null);
  }

  return (
    <Card>
      <CardHeader><CardTitle>Plan list prices (USD per month)</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          {TIERS.map((t) => (
            <div key={t} className="flex flex-col gap-2">
              <label htmlFor={`price-${t}`} className="text-sm font-medium">{TIER_LABEL[t]}</label>
              <Input id={`price-${t}`} type="number" inputMode="decimal" min={1} step="0.01" className="min-h-11" value={vals[t]} onChange={(e) => { setError(null); setVals((v) => ({ ...v, [t]: e.target.value })); }} aria-invalid={error !== null && !pending && checking === null ? true : undefined} />
              <Button type="button" variant="outline" className="min-h-11" disabled={checking !== null || busy} aria-label={`Review ${TIER_LABEL[t]} price`} onClick={() => review(t)}>{checking === t ? "Checking…" : "Review price"}</Button>
            </div>
          ))}
        </div>
        {error && !pending && <p className="text-sm text-destructive" role="alert">{error}</p>}
      </CardContent>
      <Dialog open={pending !== null} onOpenChange={(o) => { if (!o) { setPending(null); setError(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change the {pending ? TIER_LABEL[pending.tier] : ""} price?</DialogTitle>
            <DialogDescription>{pending ? `The monthly price changes to $${(pending.minor / 100).toFixed(2)}. ` : ""}New signups pay the new price.</DialogDescription>
          </DialogHeader>
          <Alert>
            <AlertTitle>Grandfathering</AlertTitle>
            <AlertDescription>
              This will not affect existing tenants until their 12-month grandfather period ends or they change plans. {pending?.grandfathered ?? 0} {(pending?.grandfathered ?? 0) === 1 ? "tenant is" : "tenants are"} currently grandfathered at the old price.
            </AlertDescription>
          </Alert>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setPending(null)}>Cancel</Button>
            <Button type="button" className="min-h-11" disabled={busy} onClick={confirm}>{busy ? "Saving…" : "Confirm price change"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
