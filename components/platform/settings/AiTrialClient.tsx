"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { stepUpFetch } from "@/components/platform/step-up";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatUsdMicro } from "@/lib/ai/byok/format";
import type { loadAdminAiOverview } from "@/lib/ai/byok/admin";

// AI BYOK Super Admin (R-29): free-trial settings, pool alerts at 70% / 90%, price-table status, per-tenant usage TOTALS (no key material).
type Overview = Awaited<ReturnType<typeof loadAdminAiOverview>>;
const FIELDS: Array<{ key: keyof Overview["settings"]; label: string; hint: string; min: number; max: number }> = [
  { key: "weeklyMessages", label: "Free messages per week", hint: "0 to 500, per company", min: 0, max: 500 },
  { key: "lifetimeDiagnoses", label: "Free photo diagnoses (lifetime)", hint: "0 to 20, per company", min: 0, max: 20 },
  { key: "embeddingBudget", label: "Free document-reading budget (tokens, lifetime)", hint: "0 to 2,000,000", min: 0, max: 2_000_000 },
  { key: "maxOutputTokens", label: "Max answer length on the trial (tokens)", hint: "100 to 1,000", min: 100, max: 1000 },
  { key: "maxToolIterations", label: "Max tool steps per message", hint: "1 to 5", min: 1, max: 5 },
  { key: "globalDailyCeiling", label: "Platform-wide trial messages per UTC day", hint: "0 to 100,000", min: 0, max: 100_000 },
  { key: "kindwiseReserve", label: "Kindwise reserve (stop trial diagnoses below this many credits)", hint: "0 to 100", min: 0, max: 100 },
];

export function AiTrialClient({ initial }: { initial: Overview }) {
  const [data, setData] = useState(initial);
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, String(initial.settings[f.key])])));
  const [kill, setKill] = useState(initial.settings.killSwitch);
  const [transition, setTransition] = useState(initial.settings.transitionAt ? initial.settings.transitionAt.slice(0, 10) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function save() {
    const next: Record<string, unknown> = { killSwitch: kill, transitionAt: transition ? `${transition}T00:00:00Z` : null };
    const errs: Record<string, string> = {};
    for (const f of FIELDS) {
      const n = Number(form[f.key]);
      if (form[f.key].trim() === "" || !Number.isInteger(n) || n < f.min || n > f.max) errs[f.key] = `Enter a whole number from ${f.min.toLocaleString()} to ${f.max.toLocaleString()}.`;
      next[f.key] = n;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    const res = await stepUpFetch("/api/super-admin/settings/ai", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).catch(() => null);
    setBusy(false);
    if (!res) return void toast.error("Could not reach the server. Try again.");
    if (handleSessionExpired(res.status)) return void toast.error("Your session expired. Sign in again to continue.");
    const j = await res.json().catch(() => null);
    if (!res.ok) {
      if (j?.field) setErrors({ [j.field]: j.message });
      return void toast.error(j?.message ?? "Could not save the settings.");
    }
    setData(j);
    toast.success("Trial settings saved and audited.");
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {!data.flagOn && <p className="rounded-lg border bg-muted/40 p-3 text-sm">AI_BYOK_ENFORCED is off: companies still run on the current platform setup. These settings apply once it is switched on.</p>}
      {!data.masterKeyHealthy && <p role="alert" className="rounded-lg border border-destructive p-3 text-sm text-destructive">The key master key is missing or invalid: companies cannot save keys until it is configured (no value is shown here).</p>}

      <Card>
        <CardHeader>
          <CardTitle>Free trial limits</CardTitle>
          <CardDescription>Business companies without their own key use the platform key within these limits. The demo store is not affected.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <div key={f.key} className="min-w-0 space-y-1.5">
                <Label htmlFor={`ai-${f.key}`}>{f.label}</Label>
                <Input id={`ai-${f.key}`} inputMode="numeric" className="min-h-11" value={form[f.key]} aria-invalid={errors[f.key] ? true : undefined} aria-describedby={`ai-${f.key}-h`} onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))} />
                <p id={`ai-${f.key}-h`} className={errors[f.key] ? "text-sm text-destructive" : "text-sm text-muted-foreground"} role={errors[f.key] ? "alert" : undefined}>{errors[f.key] ?? f.hint}</p>
              </div>
            ))}
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="ai-transition">Transition end date (existing Business companies)</Label>
              <Input id="ai-transition" type="date" className="min-h-11" value={transition} onChange={(e) => setTransition(e.target.value)} aria-describedby="ai-transition-h" />
              <p id="ai-transition-h" className="text-sm text-muted-foreground">Until this date the current platform daily cap stays; afterwards trial limits apply. Within the next 90 days, or empty.</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Switch id="ai-kill" checked={kill} onCheckedChange={(v) => setKill(!!v)} />
            <Label htmlFor="ai-kill">Kill switch: stop ALL platform-key trial use</Label>
          </div>
          <div>
            <Button type="button" className="min-h-11" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save trial settings"}</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pool alerts</CardTitle>
          <CardDescription>Warns at 70% and 90%. Kindwise remaining credits are not measured yet.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {data.alerts.map((a) => (
            <div key={a.key}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{a.label}</span>
                <span className="tabular-nums">{a.used} of {a.limit} ({a.percent}%) {a.level !== "ok" && <Badge variant="destructive">{a.level === "warn90" ? "90% or more" : "70% or more"}</Badge>}</span>
              </div>
              <Progress value={a.percent} aria-label={`${a.label}: ${a.percent}% used`} />
            </div>
          ))}
          <p className="text-sm">Free photo diagnoses used by all trial companies: <span className="tabular-nums">{data.trialDiagnosesUsed}</span></p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Price table</CardTitle>
          <CardDescription>
            Updated {data.price.updated}. {data.price.stale ? "STALE (older than 90 days): re-verify against the provider pricing pages." : "Within 90 days."} Calls on unverified or unknown models are recorded as not measured.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-1 text-sm">
            {data.price.entries.map((e) => (
              <li key={e.model} className="flex flex-wrap gap-2 [overflow-wrap:anywhere]"><span className="font-mono">{e.model}</span><span className="text-muted-foreground">{e.verified ? `verified ${e.verifiedOn}` : "unverified"}</span></li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Usage by company, this month</CardTitle>
          <CardDescription>Totals from the ledger. No keys, prompts or answers are shown. The demo store is excluded.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.usage.length === 0 ? (
            <p className="text-sm text-muted-foreground">No AI usage recorded this month.</p>
          ) : (
            <div className="relative min-w-0 overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Company</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead className="text-right">Calls</TableHead>
                    <TableHead className="text-right">Tokens</TableHead>
                    <TableHead className="text-right">Calculated cost</TableHead>
                    <TableHead className="text-right">Not measured</TableHead>
                    <TableHead className="text-right">Trial calls</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.usage.map((u) => (
                    <TableRow key={u.tenantId}>
                      <TableCell className="[overflow-wrap:anywhere]">{u.name}</TableCell>
                      <TableCell>{u.plan}</TableCell>
                      <TableCell className="text-right tabular-nums">{u.calls}</TableCell>
                      <TableCell className="text-right tabular-nums">{(u.inputTokens + u.outputTokens).toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatUsdMicro(u.costMicro)}</TableCell>
                      <TableCell className="text-right tabular-nums">{u.unmeasured}</TableCell>
                      <TableCell className="text-right tabular-nums">{u.trialCalls}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
