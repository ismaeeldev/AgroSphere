"use client";

import { useState } from "react";
import { TABLE_ROW } from "@/components/shared/table-styles";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { toast } from "@/lib/toast";
import { stepUpFetch } from "@/components/platform/step-up";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { ConfirmPrompt } from "@/components/platform/settings/ConfirmPrompt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { FlagOverrideState } from "@/lib/platform-settings/flag-overrides";

// Module 13.3 follow-up - rollout percent and per-tenant overrides for the feature flags (platform_owner only; the API re-validates
// everything and requires a fresh MFA step-up). Precedence shown to the operator: tenant override, then rollout, then the plan default.
export interface OverridableFeature { key: string; label: string }
export interface TenantOption { id: string; name: string }


async function put(body: unknown): Promise<{ ok: true; changed: boolean } | { ok: false; message: string }> {
  const res = await stepUpFetch("/api/super-admin/settings/flags", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { ok: false, message: "Could not reach the server. Try again." };
  if (handleSessionExpired(res.status)) return { ok: false, message: "Your session expired. Sign in again to continue." };
  const j = await res.json().catch(() => null);
  return res.ok ? { ok: true, changed: Boolean(j?.changed) } : { ok: false, message: j?.message ?? "Could not save the change." };
}

export function FlagOverridesClient({ initial, features, tenants }: { initial: FlagOverrideState; features: OverridableFeature[]; tenants: TenantOption[] }) {
  const [rollouts, setRollouts] = useState<Record<string, number>>(() => Object.fromEntries(initial.rollouts.map((r) => [r.featureKey, r.rolloutPercent])));
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(initial.rollouts.map((r) => [r.featureKey, String(r.rolloutPercent)])));
  const [overrides, setOverrides] = useState(initial.overrides);
  const [busy, setBusy] = useState<string | null>(null);
  const [nowMs] = useState(() => Date.now());
  const [rolloutErr, setRolloutErr] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ tenantId: "", featureKey: "", enabled: "on", reason: "", expiresAt: "" });
  const [formErr, setFormErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "rollout"; featureKey: string; percent: number | null } | { kind: "clear"; id: string; tenantId: string; featureKey: string; tenantName: string } | { kind: "add" } | null>(null);
  const label = (k: string) => features.find((f) => f.key === k)?.label ?? k;
  const tenantName = (id: string) => tenants.find((t) => t.id === id)?.name ?? "Unknown store";

  function reviewRollout(featureKey: string) {
    const raw = (drafts[featureKey] ?? "").trim();
    const percent = raw === "" ? null : Number(raw);
    if (percent !== null && (!Number.isInteger(percent) || percent < 0 || percent > 100)) { setRolloutErr((e) => ({ ...e, [featureKey]: "Enter a whole number from 0 to 100, or leave empty to stop rolling out." })); return; }
    if ((rollouts[featureKey] ?? null) === percent) { setRolloutErr((e) => ({ ...e, [featureKey]: "That is already the saved value." })); return; }
    setRolloutErr((e) => ({ ...e, [featureKey]: "" }));
    setConfirm({ kind: "rollout", featureKey, percent });
  }

  function reviewAdd() {
    if (!form.tenantId || !form.featureKey) { setFormErr("Choose a store and a feature."); return; }
    if (form.enabled === "on") {
      if (form.reason.trim().length < 10) { setFormErr("Give a reason of at least 10 characters for granting a feature outside the plan."); return; }
      if (!form.expiresAt) { setFormErr("Choose when this override ends (at most 365 days from today)."); return; }
    }
    setFormErr(null);
    setConfirm({ kind: "add" });
  }

  async function run() {
    if (!confirm || busy) return;
    if (confirm.kind === "rollout") {
      setBusy("rollout");
      const r = await put({ kind: "rollout", featureKey: confirm.featureKey, percent: confirm.percent });
      setBusy(null);
      if (!r.ok) { toast.error(r.message); setRolloutErr((e) => ({ ...e, [confirm.featureKey]: r.message })); setConfirm(null); return; }
      setRollouts((m) => { const n = { ...m }; if (confirm.percent === null) delete n[confirm.featureKey]; else n[confirm.featureKey] = confirm.percent; return n; });
      toast.success(confirm.percent === null ? `Rollout cleared for ${label(confirm.featureKey)}.` : `${label(confirm.featureKey)} now rolls out to ${confirm.percent}% of stores.`);
    } else if (confirm.kind === "clear") {
      setBusy("clear");
      const r = await put({ kind: "override", tenantId: confirm.tenantId, featureKey: confirm.featureKey, enabled: null });
      setBusy(null);
      if (!r.ok) { toast.error(r.message); setConfirm(null); return; }
      setOverrides((o) => o.filter((x) => x.id !== confirm.id));
      toast.success(`Override removed for ${confirm.tenantName}.`);
    } else {
      setBusy("add");
      const enabled = form.enabled === "on";
      const r = await put({ kind: "override", tenantId: form.tenantId, featureKey: form.featureKey, enabled, ...(enabled ? { reason: form.reason.trim(), expiresAt: new Date(form.expiresAt + "T23:59:59Z").toISOString() } : {}) });
      setBusy(null);
      if (!r.ok) { toast.error(r.message); setFormErr(r.message); setConfirm(null); return; }
      setOverrides((o) => [{ id: `${form.tenantId}:${form.featureKey}`, tenantId: form.tenantId, tenantName: tenantName(form.tenantId), featureKey: form.featureKey, enabled, updatedAt: new Date().toISOString(), expiresAt: enabled ? new Date(form.expiresAt + "T23:59:59Z").toISOString() : null, reason: enabled ? form.reason.trim() : null }, ...o.filter((x) => !(x.tenantId === form.tenantId && x.featureKey === form.featureKey))]);
      toast.success(`${label(form.featureKey)} is now ${enabled ? "on" : "off"} for ${tenantName(form.tenantId)}.`);
      setForm({ tenantId: "", featureKey: "", enabled: "on", reason: "", expiresAt: "" });
    }
    setConfirm(null);
  }

  const confirmText = !confirm ? null
    : confirm.kind === "rollout" ? { title: "Change the rollout?", description: confirm.percent === null ? `${label(confirm.featureKey)} goes back to the plan default for stores without an override.` : `${label(confirm.featureKey)} will be on for ${confirm.percent}% of stores without an override, regardless of plan. Raising the percent only ever adds stores.`, confirmLabel: "Confirm rollout" }
    : confirm.kind === "clear" ? { title: "Remove this override?", description: `${confirm.tenantName} goes back to the rollout or plan default for ${label(confirm.featureKey)}.`, confirmLabel: "Remove override" }
    : { title: "Apply this override?", description: `${label(form.featureKey)} will be ${form.enabled === "on" ? "on" : "off"} for ${tenantName(form.tenantId)} whatever its plan or the rollout says.`, confirmLabel: "Apply override" };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Rollout and tenant overrides</CardTitle>
          <CardDescription>Order of precedence: a store override, then the rollout percent, then the plan default from the matrix above. Core features and plan limits cannot be overridden. Changes apply to the next plan check.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <section aria-labelledby="rollout-h" className="flex flex-col gap-2">
            <h2 id="rollout-h" className="font-heading text-base font-semibold">Rollout percent</h2>
            <div className="relative overflow-x-auto rounded-xl border bg-card shadow-xs">
              <table className="w-full min-w-[560px] text-sm">
                <caption className="sr-only">Rollout percent by feature</caption>
                <thead className="bg-muted/60 text-start text-xs font-semibold tracking-wide text-muted-foreground"><tr><th scope="col" className="px-3 py-2 text-start font-medium">Feature</th><th scope="col" className="px-3 py-2 text-start font-medium">Stores (%)</th><th scope="col" className="px-3 py-2 text-end font-medium"><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {features.map((f) => (
                    <tr key={f.key} className={cn("align-top", TABLE_ROW)}>
                      <th scope="row" className="px-3 py-2 text-start font-normal break-words">{f.label}</th>
                      <td className="px-3 py-2 text-start">
                        <Input type="number" inputMode="numeric" min={0} max={100} step={1} className="min-h-11 w-28" placeholder="Not set" value={drafts[f.key] ?? ""} aria-label={`Rollout percent for ${f.label}`} aria-invalid={rolloutErr[f.key] ? true : undefined} onChange={(e) => { setDrafts((d) => ({ ...d, [f.key]: e.target.value })); setRolloutErr((x) => ({ ...x, [f.key]: "" })); }} />
                        {rolloutErr[f.key] && <p className="mt-1 text-xs text-destructive" role="alert">{rolloutErr[f.key]}</p>}
                      </td>
                      <td className="px-3 py-2 text-end"><Button type="button" variant="outline" className="min-h-11" aria-label={`Review rollout for ${f.label}`} onClick={() => reviewRollout(f.key)}>Review</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="ov-h" className="flex flex-col gap-3">
            <h2 id="ov-h" className="font-heading text-base font-semibold">Store overrides</h2>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-end">
              <div className="flex flex-col gap-1.5"><label htmlFor="ov-tenant" className="text-sm font-medium">Store</label>
                <NativeSelect id="ov-tenant" value={form.tenantId} onChange={(e) => { setFormErr(null); setForm((f) => ({ ...f, tenantId: e.target.value })); }}><option value="">Choose a store</option>{tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</NativeSelect></div>
              <div className="flex flex-col gap-1.5"><label htmlFor="ov-feature" className="text-sm font-medium">Feature</label>
                <NativeSelect id="ov-feature" value={form.featureKey} onChange={(e) => { setFormErr(null); setForm((f) => ({ ...f, featureKey: e.target.value })); }}><option value="">Choose a feature</option>{features.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</NativeSelect></div>
              <div className="flex flex-col gap-1.5"><label htmlFor="ov-state" className="text-sm font-medium">State</label>
                <NativeSelect id="ov-state" value={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.value }))}><option value="on">On</option><option value="off">Off</option></NativeSelect></div>
              <Button type="button" className="min-h-11" onClick={reviewAdd}>Review override</Button>
            </div>
            {form.enabled === "on" && (
              <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                <div className="flex flex-col gap-1.5"><label htmlFor="ov-reason" className="text-sm font-medium">Reason (required when switching a feature on)</label>
                  <Input id="ov-reason" value={form.reason} maxLength={300} onChange={(e) => { setFormErr(null); setForm((f) => ({ ...f, reason: e.target.value })); }} placeholder="e.g. 30-day pilot agreed with the owner" /></div>
                <div className="flex flex-col gap-1.5"><label htmlFor="ov-expiry" className="text-sm font-medium">Ends on</label>
                  <Input id="ov-expiry" type="date" value={form.expiresAt} onChange={(e) => { setFormErr(null); setForm((f) => ({ ...f, expiresAt: e.target.value })); }} /></div>
              </div>
            )}
            {formErr && <p className="text-sm text-destructive" role="alert">{formErr}</p>}
            {overrides.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No store overrides yet. Stores follow the rollout or their plan.</p>
            ) : (
              <div className="relative overflow-x-auto rounded-xl border bg-card shadow-xs">
                <table className="w-full min-w-[560px] text-sm">
                  <caption className="sr-only">Store overrides</caption>
                  <thead className="bg-muted/60 text-start text-xs font-semibold tracking-wide text-muted-foreground"><tr><th scope="col" className="px-3 py-2 text-start font-medium">Store</th><th scope="col" className="px-3 py-2 text-start font-medium">Feature</th><th scope="col" className="px-3 py-2 text-start font-medium">State</th><th scope="col" className="px-3 py-2 text-start font-medium">Ends</th><th scope="col" className="px-3 py-2 text-end font-medium"><span className="sr-only">Action</span></th></tr></thead>
                  <tbody>
                    {overrides.map((o) => (
                      <tr key={o.id} className={TABLE_ROW}>
                        <td className="px-3 py-2 text-start break-words">{o.tenantName}</td>
                        <td className="px-3 py-2 text-start break-words">{label(o.featureKey)}</td>
                        <td className="px-3 py-2 text-start font-medium">{o.enabled ? "On" : "Off"}</td>
                        <td className="px-3 py-2 text-start text-xs text-muted-foreground" title={o.reason ?? undefined}>{o.expiresAt ? (new Date(o.expiresAt).getTime() <= nowMs ? "Expired " : "") + o.expiresAt.slice(0, 10) : "-"}</td>
                        <td className="px-3 py-2 text-end"><Button type="button" variant="outline" className="min-h-11" aria-label={`Remove override for ${o.tenantName}, ${label(o.featureKey)}`} onClick={() => setConfirm({ kind: "clear", id: o.id, tenantId: o.tenantId, featureKey: o.featureKey, tenantName: o.tenantName })}>Remove</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </CardContent>
      </Card>
      <ConfirmPrompt open={confirm !== null} onOpenChange={(o) => { if (!o && !busy) setConfirm(null); }} title={confirmText?.title ?? ""} description={confirmText?.description ?? ""} confirmLabel={confirmText?.confirmLabel ?? "Confirm"} destructive={confirm?.kind === "clear"} busy={busy !== null} onConfirm={run} />
    </div>
  );
}
