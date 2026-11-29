"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { AlertTriangle, Check, CircleSlash, Eye, EyeOff, KeyRound, Loader2, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { Field } from "@/components/dashboard/ui/Field";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { LineChart } from "@/components/dashboard/charts/lazy";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { formatCountCompact, formatUsdMicro } from "@/lib/ai/byok/format";

// AI keys, model, limits, usage and backup provider (docs/AI-BYOK-MASTER-PROMPT.md section 6). Every number comes from the usage
// ledger (provider-reported tokens x the price table); there is no provider balance and no assumed figure anywhere.

type Provider = "openai" | "anthropic" | "kindwise";
type KeyView = { provider: Provider; connected: boolean; last4: string | null; status: "valid" | "invalid" | "out_of_credit" | "not_connected"; validatedAt: string | null };
type Totals = { calls: number; inputTokens: number; outputTokens: number; costMicro: number; unmeasuredCalls: number };
interface Overview {
  flagOn: boolean;
  transitionEndsAt: string | null;
  canWrite: boolean;
  masterKeyHealthy: boolean;
  timezone: string;
  keys: KeyView[];
  settings: { chatModel: string; fallbackEnabled: boolean; dailyMessages: number | null; monthlyMessages: number | null; dailySpendUsd: number | null; monthlySpendUsd: number | null; maxOutputTokens: number; perVisitorPerHour: number | null };
  models: Array<{ id: string; label: string; tier: string; description: string }>;
  usage: { today: Totals; week: Totals; month: Totals; trend: Array<{ day: string; calls: number; costMicro: number }>; recent: Array<{ at: string; feature: string; provider: string; model: string; inputTokens: number | null; outputTokens: number | null; costMicro: number | null; status: string }>; priceTableUpdated: string };
  bars: Array<{ kind: "messages" | "spend"; window: "day" | "month"; used: number; limit: number; percent: number; state: "ok" | "warn" | "reached" }>;
  trial: null | { weeklyUsed: number; weeklyLimit: number; resetsAt: string; diagnosesUsed: number; diagnosesLimit: number; killSwitch: boolean };
  showCost: boolean;
}

const PROVIDERS: Array<{ id: Provider; name: string; required: boolean; hint: string }> = [
  { id: "openai", name: "OpenAI", required: true, hint: "Required. Used for answers and for reading your documents." },
  { id: "anthropic", name: "Anthropic", required: false, hint: "Optional backup for answers when OpenAI is unavailable." },
  { id: "kindwise", name: "Kindwise", required: false, hint: "Optional. Used for crop photo diagnosis." },
];
const STATUS: Record<KeyView["status"], { label: string; variant: "secondary" | "destructive" | "outline"; icon: typeof Check }> = {
  valid: { label: "Valid", variant: "secondary", icon: Check },
  invalid: { label: "Invalid", variant: "destructive", icon: AlertTriangle },
  out_of_credit: { label: "Out of credit", variant: "destructive", icon: AlertTriangle },
  not_connected: { label: "Not connected", variant: "outline", icon: CircleSlash },
};
const NEXT_STEP: Partial<Record<KeyView["status"], string>> = {
  invalid: "The provider rejected this key, so the assistant is paused for your customers. Paste a new key to restart it.",
  out_of_credit: "The provider says this account has no credit, so the assistant is paused for your customers. Add credit with the provider; the key is re-checked automatically.",
};
const FEATURE_LABEL: Record<string, string> = { chat: "Answer", tools: "Answer (tools)", embedding: "Reading documents", rewrite: "Follow-up rewrite", rerank: "Ranking", diagnosis: "Photo diagnosis" };

function StatusBadge({ status }: { status: KeyView["status"] }) {
  const s = STATUS[status];
  const Icon = s.icon;
  return (
    <Badge variant={s.variant} className="h-6 gap-1 px-2.5 shadow-2xs font-mono text-xs">
      <Icon aria-hidden="true" />
      {s.label}
    </Badge>
  );
}

function UsageCard({ title, t, showCost }: { title: string; t: Totals; showCost: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-border/80 bg-card/70 p-4.5 shadow-2xs backdrop-blur-xs">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
      <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-foreground">{t.calls} <span className="text-sm font-normal text-muted-foreground">{t.calls === 1 ? "call" : "calls"}</span></p>
      <p className="mt-1 font-mono text-xs tabular-nums text-muted-foreground">{formatCountCompact(t.inputTokens + t.outputTokens)} tokens</p>
      {showCost && <p className="mt-1.5 text-xs text-muted-foreground">Calculated cost: <span className="font-mono font-semibold tabular-nums text-foreground">{formatUsdMicro(t.costMicro)}</span></p>}
      {t.unmeasuredCalls > 0 && <p className="mt-1 text-xs text-muted-foreground/80">{t.unmeasuredCalls} not measured (shown separately, not priced)</p>}
    </div>
  );
}

export function AiKeysSection() {
  const [data, setData] = useState<Overview | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "impersonating" | "forbidden">("loading");
  const [errMsg, setErrMsg] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setState("loading");
      try {
        const res = await fetch("/api/dashboard/ai/usage");
        const body = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.status === 403 && body?.error === "impersonation_blocked") return setState("impersonating");
        if (res.status === 403) return setState("forbidden");
        if (!res.ok) throw parseApiError(body);
        setData(body as Overview);
        setState("ready");
      } catch (e) {
        if (cancelled) return;
        setErrMsg(apiErrorMessage(e, "Something went wrong."));
        setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);

  if (state === "loading")
    return (
      <div className="flex flex-col gap-4" role="status" aria-label="Loading AI keys and usage">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  if (state === "impersonating")
    return (
      <Alert>
        <ShieldAlert aria-hidden="true" />
        <AlertTitle>Not available while impersonating</AlertTitle>
        <AlertDescription>AI keys, limits and usage cannot be viewed or changed while you are signed in as a support session. Sign in as the company owner to manage them.</AlertDescription>
      </Alert>
    );
  if (state === "forbidden") return null; // roles outside owner/admin/finance never see this section
  if (state === "error" || !data)
    return (
      <Alert variant="destructive">
        <AlertTriangle aria-hidden="true" />
        <AlertTitle>We could not load your AI usage</AlertTitle>
        <AlertDescription>
          <p>{errMsg || "Something went wrong."}</p>
          <Button type="button" variant="outline" size="sm" className="mt-2 min-h-11" onClick={refresh}>Try again</Button>
        </AlertDescription>
      </Alert>
    );
  return <Loaded data={data} onChanged={refresh} />;
}

function Loaded({ data, onChanged }: { data: Overview; onChanged: () => void }) {
  const ro = !data.canWrite;
  const roNote = ro ? <p className="text-sm text-muted-foreground">You can view this section. Only the company owner can change it.</p> : null;
  const noUsage = data.usage.month.calls === 0 && data.usage.recent.length === 0;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {!data.flagOn && (
        <Alert>
          <KeyRound aria-hidden="true" />
          <AlertTitle>Company AI keys are not switched on yet</AlertTitle>
          <AlertDescription>The assistant keeps using the platform&apos;s current setup. You can prepare your keys here; they take effect when this feature is switched on.</AlertDescription>
        </Alert>
      )}
      {data.transitionEndsAt && (
        <Alert>
          <KeyRound aria-hidden="true" />
          <AlertTitle>Add your own AI key before {new Date(data.transitionEndsAt).toLocaleDateString()}</AlertTitle>
          <AlertDescription>Your assistant currently runs on the platform&apos;s shared setup. After this date it needs your own OpenAI key, or it falls back to a small free trial. Connect your key below to avoid any interruption.</AlertDescription>
        </Alert>
      )}
      {data.flagOn && !data.masterKeyHealthy && (
        <Alert variant="destructive">
          <ShieldAlert aria-hidden="true" />
          <AlertTitle>Key storage is unavailable</AlertTitle>
          <AlertDescription>Saving keys is paused. Please contact support.</AlertDescription>
        </Alert>
      )}
      {data.trial && (
        <Alert>
          <KeyRound aria-hidden="true" />
          <AlertTitle>You are on the free trial</AlertTitle>
          <AlertDescription>
            {data.trial.killSwitch ? "The free trial is paused. Connect your own OpenAI key to keep the assistant running." : `${data.trial.weeklyUsed} of ${data.trial.weeklyLimit} free messages used this week, resets ${new Date(data.trial.resetsAt).toUTCString().replace(" GMT", " UTC")}. ${data.trial.diagnosesUsed} of ${data.trial.diagnosesLimit} free photo diagnoses used. Connect your own OpenAI key for no free-trial limits.`}
          </AlertDescription>
        </Alert>
      )}
      <ConnectionCard data={data} ro={ro} roNote={roNote} onChanged={onChanged} />
      <ModelCard data={data} ro={ro} onChanged={onChanged} />
      <LimitsCard data={data} ro={ro} onChanged={onChanged} />
      <FormSectionCard id="ai-usage" title="Usage" description={`Calculated from provider-reported tokens x price table (updated ${data.usage.priceTableUpdated}). Times use your store time zone (${data.timezone}).`}>
        {noUsage ? (
          <div className="rounded-lg border border-dashed p-6 text-center">
            <p className="font-medium">No AI usage yet</p>
            <p className="mt-1 text-sm text-muted-foreground">{data.keys.find((k) => k.provider === "openai")?.connected ? "Usage appears here after your assistant answers its first question." : "Connect your OpenAI key above, then your assistant can start answering."}</p>
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <UsageCard title="Today" t={data.usage.today} showCost={data.showCost} />
              <UsageCard title="This week" t={data.usage.week} showCost={data.showCost} />
              <UsageCard title="This month" t={data.usage.month} showCost={data.showCost} />
            </div>
            {data.usage.month.unmeasuredCalls > 0 && <p className="text-sm text-muted-foreground">Some calls did not report their usage, so they are counted as calls but not priced.</p>}
            <LineChart
              data={data.usage.trend.map((d) => ({ day: d.day, calls: d.calls }))}
              xKey="day"
              series={[{ key: "calls", label: "Calls per day" }]}
              format={{ kind: "number" }}
              ariaLabel="AI calls per day over the last 30 days"
              heightClass="h-48 sm:h-56"
              emptyText="No calls in this period"
            />
            <div className="min-w-0 overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>What</TableHead>
                    <TableHead className="text-right">Tokens</TableHead>
                    {data.showCost && <TableHead className="text-right">Calculated cost</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.usage.recent.map((r) => (
                    <TableRow key={r.at + r.feature + r.model}>
                      <TableCell className="whitespace-nowrap">{new Date(r.at).toLocaleString()}</TableCell>
                      <TableCell>{FEATURE_LABEL[r.feature] ?? r.feature} <span className="text-muted-foreground">({r.model})</span>{r.status === "unmeasured" && <Badge variant="outline" className="ms-2">Not measured</Badge>}{r.status === "failed" && <Badge variant="outline" className="ms-2">Failed</Badge>}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.inputTokens === null ? "-" : formatCountCompact((r.inputTokens ?? 0) + (r.outputTokens ?? 0))}</TableCell>
                      {data.showCost && <TableCell className="text-right tabular-nums">{r.costMicro === null ? "-" : formatUsdMicro(r.costMicro)}</TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </FormSectionCard>
      <FallbackCard data={data} ro={ro} onChanged={onChanged} />
    </div>
  );
}

function ConnectionCard({ data, ro, roNote, onChanged }: { data: Overview; ro: boolean; roNote: React.ReactNode; onChanged: () => void }) {
  return (
    <FormSectionCard id="ai-connection" title="Connection" description="Your assistant runs on your own provider accounts and your own spend. Keys are stored encrypted and only the last 4 characters are ever shown.">
      {roNote}
      <ul className="flex flex-col gap-4">
        {PROVIDERS.map((p) => (
          <li key={p.id} className="min-w-0 rounded-lg border p-4">
            <ProviderRow p={p} view={data.keys.find((k) => k.provider === p.id)!} ro={ro} model={data.settings.chatModel} onChanged={onChanged} />
          </li>
        ))}
      </ul>
    </FormSectionCard>
  );
}

function ProviderRow({ p, view, ro, model, onChanged }: { p: (typeof PROVIDERS)[number]; view: KeyView; ro: boolean; model: string; onChanged: () => void }) {
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/dashboard/ai/keys", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: p.id, key: value, model }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message ?? "We could not save this key.");
        return;
      }
      setValue("");
      setShow(false);
      toast.success(`${p.name} key saved and checked.`);
      onChanged();
    } catch {
      setError("We could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      const res = await fetch("/api/dashboard/ai/keys", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: p.id }) });
      if (!res.ok) throw new Error("failed");
      toast.success(`${p.name} key removed.`);
      onChanged();
    } catch {
      toast.error("We could not remove the key. Try again.");
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{p.name}{p.required ? "" : " (optional)"}</h3>
        <StatusBadge status={view.status} />
      </div>
      <p className="text-sm text-muted-foreground">{p.hint}</p>
      {view.connected && <p className="text-sm">Saved key ending in <span className="font-mono">{view.last4}</span></p>}
      {NEXT_STEP[view.status] && <p role="status" className="text-sm text-destructive">{NEXT_STEP[view.status]}</p>}
      {!ro && (
        <form
          className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim() && !busy) void save();
          }}
        >
          <Field label={view.connected ? `Replace ${p.name} key` : `${p.name} key`} error={error} className="flex-1" labelAside={null}>
            {(fp) => (
              <div className="flex min-w-0 gap-2">
                <Input {...fp} type={show ? "text" : "password"} autoComplete="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Paste the key" className="min-h-11 min-w-0 flex-1 font-mono" />
                <Button type="button" variant="outline" className="min-h-11 min-w-11" aria-label={show ? "Hide key" : "Show key"} aria-pressed={show} onClick={() => setShow((s) => !s)}>
                  {show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </Button>
              </div>
            )}
          </Field>
          <Button type="submit" className="min-h-11" disabled={busy || !value.trim()}>
            {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
            {busy ? "Testing key…" : "Test and save"}
          </Button>
          {view.connected && (
            <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => setConfirmRemove(true)}>
              Remove key
            </Button>
          )}
        </form>
      )}
      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the {p.name} key?</AlertDialogTitle>
            <AlertDialogDescription>
              {p.id === "openai" ? "Your assistant will stop answering with your own account right away and fall back to the limited free trial." : `The ${p.name} key is deleted right away.`} You can add a key again at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep key</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>Remove key</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

async function saveSettings(patch: Record<string, unknown>): Promise<string | null> {
  const res = await fetch("/api/dashboard/ai/usage", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
  const body = await res.json().catch(() => null);
  return res.ok ? null : (body?.message ?? "We could not save that.");
}

function ModelCard({ data, ro, onChanged }: { data: Overview; ro: boolean; onChanged: () => void }) {
  const [model, setModel] = useState(data.settings.chatModel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = data.models.find((m) => m.id === model);
  const disabled = ro || !!data.trial;
  return (
    <FormSectionCard id="ai-model" title="Model" description="The model that writes your assistant's answers. Reading your documents always uses a fixed model.">
      {data.trial && <p className="text-sm text-muted-foreground">During the free trial the lowest-cost model is used. Connect your own OpenAI key to choose.</p>}
      <Field label="Answer model" error={error} hint={current ? `${current.tier}. ${current.description}` : undefined}>
        {(fp) => (
          <NativeSelect {...fp} value={model} disabled={disabled || busy} onChange={(e) => setModel(e.target.value)} className="min-h-11">
            {data.models.map((m) => (
              <option key={m.id} value={m.id}>{m.label} ({m.tier})</option>
            ))}
          </NativeSelect>
        )}
      </Field>
      {!disabled && (
        <div>
          <Button
            type="button"
            className="min-h-11"
            disabled={busy || model === data.settings.chatModel}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const e = await saveSettings({ chatModel: model });
              setBusy(false);
              if (e) setError(e);
              else {
                toast.success("Model saved.");
                onChanged();
              }
            }}
          >
            {busy ? "Saving…" : "Save model"}
          </Button>
        </div>
      )}
    </FormSectionCard>
  );
}

function LimitsCard({ data, ro, onChanged }: { data: Overview; ro: boolean; onChanged: () => void }) {
  const s = data.settings;
  const [f, setF] = useState({ dailyMessages: s.dailyMessages?.toString() ?? "", monthlyMessages: s.monthlyMessages?.toString() ?? "", dailySpendUsd: s.dailySpendUsd?.toString() ?? "", monthlySpendUsd: s.monthlySpendUsd?.toString() ?? "", perVisitorPerHour: s.perVisitorPerHour?.toString() ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = ro || !!data.trial;
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <FormSectionCard id="ai-limits" title="Limits" description="Optional caps so the assistant can never spend more than you decide. When a limit is reached the assistant pauses politely for your customers. Empty means no limit.">
      {data.trial && <p className="text-sm text-muted-foreground">Limits apply to your own key. During the free trial the platform&apos;s trial limits apply.</p>}
      {data.bars.length > 0 && (
        <ul className="flex flex-col gap-3">
          {data.bars.map((b) => {
            const label = `${b.window === "day" ? "Daily" : "Monthly"} ${b.kind === "spend" ? "spending" : "messages"}`;
            const used = b.kind === "spend" ? formatUsdMicro(b.used) : String(b.used);
            const lim = b.kind === "spend" ? formatUsdMicro(b.limit) : String(b.limit);
            return (
              <li key={`${b.kind}${b.window}`} className="min-w-0">
                <div className="flex flex-wrap justify-between gap-2 text-sm">
                  <span>{label}</span>
                  <span className="tabular-nums">{used} of {lim} ({b.percent}%)</span>
                </div>
                <Progress value={b.percent} aria-label={`${label}: ${b.percent}% used`} />
                {b.state !== "ok" && <p className="mt-1 text-sm text-destructive" role="status">{b.state === "reached" ? "Limit reached: the assistant is paused until it resets or you raise the limit." : "Warning: 80% of this limit is used."}</p>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Daily messages" hint="Whole number, empty for no limit">{(fp) => <Input {...fp} inputMode="numeric" disabled={disabled} value={f.dailyMessages} onChange={set("dailyMessages")} className="min-h-11" />}</Field>
        <Field label="Monthly messages" hint="Whole number, empty for no limit">{(fp) => <Input {...fp} inputMode="numeric" disabled={disabled} value={f.monthlyMessages} onChange={set("monthlyMessages")} className="min-h-11" />}</Field>
        <Field label="Daily spending (USD)" hint="Calculated cost, empty for no limit">{(fp) => <Input {...fp} inputMode="decimal" disabled={disabled} value={f.dailySpendUsd} onChange={set("dailySpendUsd")} className="min-h-11" />}</Field>
        <Field label="Monthly spending (USD)" hint="Calculated cost, empty for no limit">{(fp) => <Input {...fp} inputMode="decimal" disabled={disabled} value={f.monthlySpendUsd} onChange={set("monthlySpendUsd")} className="min-h-11" />}</Field>
        <Field label="Questions per visitor per hour" hint="Tighten how much one visitor can ask. Empty uses the default.">{(fp) => <Input {...fp} inputMode="numeric" disabled={disabled} value={f.perVisitorPerHour} onChange={set("perVisitorPerHour")} className="min-h-11" />}</Field>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!disabled && (
        <div>
          <Button
            type="button"
            className="min-h-11"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const e = await saveSettings({ dailyMessages: num(f.dailyMessages), monthlyMessages: num(f.monthlyMessages), dailySpendUsd: num(f.dailySpendUsd), monthlySpendUsd: num(f.monthlySpendUsd), perVisitorPerHour: num(f.perVisitorPerHour) });
              setBusy(false);
              if (e) setError(e);
              else {
                toast.success("Limits saved.");
                onChanged();
              }
            }}
          >
            {busy ? "Saving…" : "Save limits"}
          </Button>
        </div>
      )}
    </FormSectionCard>
  );
}

function FallbackCard({ data, ro, onChanged }: { data: Overview; ro: boolean; onChanged: () => void }) {
  const [on, setOn] = useState(data.settings.fallbackEnabled);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasAnthropic = data.keys.find((k) => k.provider === "anthropic")?.connected;
  const disabled = ro || !!data.trial || !hasAnthropic;
  return (
    <FormSectionCard id="ai-fallback" title="Backup provider" description="Optional. If OpenAI is unavailable, answers can be written by Anthropic instead. Off by default.">
      {!hasAnthropic && <p className="text-sm text-muted-foreground">Add an Anthropic key in Connection to use a backup provider.</p>}
      <div className="flex items-center gap-3">
        <Switch id="ai-fallback-switch" checked={on} disabled={disabled || busy} onCheckedChange={(v) => setOn(!!v)} aria-describedby="ai-fallback-note" />
        <label htmlFor="ai-fallback-switch" className="text-sm font-medium">Use Anthropic as a backup for answers</label>
      </div>
      <p id="ai-fallback-note" className="text-sm text-muted-foreground">When this is on, your customers&apos; questions can be sent to a second vendor (Anthropic). You are responsible for telling your customers about this. It is never used for reading documents or photo diagnosis.</p>
      {on && !data.settings.fallbackEnabled && (
        <div className="flex items-start gap-3">
          <Checkbox id="ai-fallback-ack" checked={ack} onCheckedChange={(v) => setAck(!!v)} disabled={disabled} />
          <label htmlFor="ai-fallback-ack" className="text-sm">I understand and will inform my customers.</label>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!disabled && (
        <div>
          <Button
            type="button"
            className="min-h-11"
            disabled={busy || on === data.settings.fallbackEnabled || (on && !ack)}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const e = await saveSettings({ fallbackEnabled: on, fallbackAcknowledged: on ? ack : false });
              setBusy(false);
              if (e) setError(e);
              else {
                toast.success(on ? "Backup provider turned on." : "Backup provider turned off.");
                onChanged();
              }
            }}
          >
            {busy ? "Saving…" : "Save backup setting"}
          </Button>
        </div>
      )}
    </FormSectionCard>
  );
}
