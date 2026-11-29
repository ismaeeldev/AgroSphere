"use client";

import { useRef, useState } from "react";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { toast } from "@/lib/toast";
import { stepUpFetch } from "@/components/platform/step-up";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CspSummary } from "@/lib/csp-reports";
import type { RetentionSummary } from "@/lib/retention/summary";
import type { BackupSummary } from "@/lib/backup/run";
import type { ObservabilityData } from "@/lib/observability/incidents";
import { BUDGET_STATUS_LABEL, PERFORMANCE_SNAPSHOT, type BudgetStatus } from "@/lib/observability/performance-snapshot";

// Module 14.3 - /super-admin/observability. SINGLE column of Cards in the contract's FIXED order:
// Recent Incidents (with Declare incident) now sits FIRST so an active incident is the first thing staff see; then
// Synthetic Checks, Cost Anomalies, Security/CSP (14.4), Data Lifecycle (14.5/14.6), Performance (14.8).
const LABEL: Record<string, string> = { checkout: "Checkout", chat: "Chat", diagnose: "Diagnose" };
const SEV: Record<string, string> = { sev1: "SEV-1", sev2: "SEV-2", sev3: "SEV-3" };
const when = (iso: string | null) => (iso ? new Date(iso).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "never");
const btn = "min-h-11 min-w-11";
const n = (v: number) => v.toLocaleString("en-US");

function RetentionRow({ retention }: { retention: RetentionSummary | null }) {
  if (retention === null) return <p className="text-sm text-muted-foreground">Retention status is unavailable right now.</p>;
  const run = retention.lastRun;
  if (!run) return <p className="text-sm text-muted-foreground" data-testid="retention-never">Retention sweep has not run yet.</p>;
  const failed = run.results.filter((r) => r.status === "failed");
  const anyFailed = run.status === "failed" || run.status === "partial_failure" || run.status === "abandoned" || failed.length > 0;
  return (
    <div className="flex flex-col gap-1" data-testid="retention-row">
      <p className="text-sm font-medium">
        Retention - last run {when(run.startedAt)}
        {run.status === "running" ? " (in progress)" : ""}
      </p>
      {anyFailed ? (
        <p role="alert" className="text-sm text-destructive" data-testid="retention-failed">
          Last run failed{failed.length > 0 ? `: ${failed.map((f) => f.category).join(", ")}` : run.status === "abandoned" ? ": run did not finish" : ""}
        </p>
      ) : null}
      {retention.stale ? (
        <p role="alert" className="text-sm text-destructive" data-testid="retention-stale">
          No retention run in over 36 hours; the daily job may not be running.
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground" data-testid="retention-counts">
        {run.results.length === 0
          ? "No category results recorded."
          : run.results.map((r) => `${r.category}: ${n(r.count)} ${r.action}${r.status === "failed" ? " (failed)" : ""}`).join(" · ")}
      </p>
    </div>
  );
}

function BackupRow({ backup }: { backup: BackupSummary | null }) {
  if (backup === null) return <p className="text-sm text-muted-foreground">Backup status is unavailable right now.</p>;
  const failed = backup.lastRun?.status === "failed";
  return (
    <div className="flex flex-col gap-1" data-testid="backup-row">
      <p className="flex items-center gap-2 text-sm font-medium">
        <span aria-hidden="true" data-testid="backup-indicator" data-state={failed || backup.stale ? "red" : "green"} className={`inline-block size-2.5 shrink-0 rounded-full ${failed || backup.stale ? "bg-destructive" : "bg-success"}`} />
        Backup - last success {backup.lastSuccess ? when(backup.lastSuccess.at) : "never"}
        {backup.lastSuccess?.sizeBytes != null ? ` (${(backup.lastSuccess.sizeBytes / 1_048_576).toFixed(1)} MB)` : ""}
      </p>
      {failed ? (
        <p role="alert" className="text-sm text-destructive" data-testid="backup-failed">
          Last backup run failed{backup.lastRun?.error ? `: ${backup.lastRun.error}` : ""}
        </p>
      ) : null}
      {backup.stale ? (
        <p role="alert" className="text-sm text-destructive" data-testid="backup-stale">
          {backup.lastSuccess ? "No successful backup in over 36 hours; the daily backup job may not be running." : "No successful backup has been recorded yet."}
        </p>
      ) : null}
      {!backup.stale && !failed ? <p className="text-sm text-foreground" data-testid="backup-ok">Healthy</p> : null}
    </div>
  );
}

const BUDGET_BADGE: Record<BudgetStatus, string> = {
  within: "border-success/40 bg-success/15 text-foreground",
  config: "border-border bg-primary/10 text-foreground",
  "needs-load-test": "border-warning/50 bg-warning/15 text-foreground",
};
const BUDGET_MARK: Record<BudgetStatus, string> = { within: "✓", config: "●", "needs-load-test": "!" };

function ConfirmAction({ label, title, description, confirmLabel, disabled, onConfirm }: { label: string; title: string; description: string; confirmLabel: string; disabled: boolean; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="outline" className={btn} disabled={disabled}>{label}</Button>} />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// Declares an incident through the existing POST /api/super-admin/observability/incidents API.
function DeclareIncident({ busy, onDeclare }: { busy: boolean; onDeclare: (v: { severity: string; title: string; summary?: string }) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [severity, setSeverity] = useState("sev2");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  if (!open) {
    return (
      <div className="mb-4">
        <Button variant="outline" className={btn} onClick={() => setOpen(true)}>Declare incident</Button>
      </div>
    );
  }
  return (
    <form
      className="mb-4 flex flex-col gap-3 rounded-lg border p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await onDeclare({ severity, title: title.trim(), summary: summary.trim() || undefined });
        setTitle("");
        setSummary("");
        setOpen(false);
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-medium">
        Severity
        <NativeSelect value={severity} onChange={(e) => setSeverity(e.target.value)} className="h-11 rounded-md border bg-background px-2 text-sm font-normal">
          <option value="sev1">SEV-1 (critical, customer-facing outage)</option>
          <option value="sev2">SEV-2 (major degradation)</option>
          <option value="sev3">SEV-3 (minor)</option>
        </NativeSelect>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Title
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required className="font-normal" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Summary (optional)
        <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} maxLength={1000} className="font-normal" />
      </label>
      <div className="flex gap-2">
        <Button type="submit" className={btn} disabled={busy || title.trim().length === 0}>Declare</Button>
        <Button type="button" variant="outline" className={btn} onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

// Resolves true on success, otherwise the server's message (or a generic one) so the operator sees WHY it failed.
async function call(url: string, method: string, body?: unknown): Promise<true | string> {
  try {
    const res = await stepUpFetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (res.ok) return true;
    const j = (await res.json().catch(() => null)) as { message?: string } | null;
    return j?.message ?? "That action failed. Please try again.";
  } catch {
    return "Network error. Check your connection and try again.";
  }
}

export function ObservabilityView({ data, loadError = false, csp = null, retention = null, backup = null, refresh = () => undefined }: { data: ObservabilityData | null; loadError?: boolean; csp?: CspSummary | null; retention?: RetentionSummary | null; backup?: BackupSummary | null; refresh?: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const inFlight = useRef(false);
  const act = async (key: string, fn: () => Promise<true | string>, successMessage = "Done.") => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(key);
    setMsg(null);
    let ok: true | string = "That action failed. Please try again.";
    try {
      ok = await fn();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
    if (ok === true) {
      toast.success(successMessage);
      refresh();
    } else {
      setMsg(ok);
      toast.error(ok);
    }
  };

  if (loadError || !data) {
    return (
      <Card role="alert">
        <CardHeader>
          <CardTitle>Observability could not be loaded</CardTitle>
          <CardDescription>The database did not answer. Reload to retry.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  const byType = new Map(data.checks.map((c) => [c.checkType, c]));
  const open = data.alerts.filter((a) => !a.reviewed);

  return (
    <div className="flex flex-col gap-6" data-testid="observability">
      {msg ? (
        <p role="alert" className="text-sm text-destructive">
          {msg}
        </p>
      ) : null}

      <Card data-slot="recent-incidents">
        <CardHeader>
          <CardTitle>Recent incidents</CardTitle>
          <CardDescription>SEV-1 and SEV-2 only. Process: docs/incident-response.md.</CardDescription>
        </CardHeader>
        <CardContent>
          <DeclareIncident busy={busy === "declare"} onDeclare={(v) => act("declare", () => call("/api/super-admin/observability/incidents", "POST", v), "Incident declared.")} />
          {data.incidents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No SEV-1 or SEV-2 incidents recorded.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border/70">
              {data.incidents.map((i) => (
                <li key={i.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge variant={i.severity === "sev1" ? "destructive" : "secondary"}>{SEV[i.severity] ?? i.severity}</Badge>
                    <span className="font-medium">{i.title}</span>
                    <span className="text-sm text-muted-foreground">
                      <span className="capitalize">{i.status.replace(/_/g, " ")}</span>, started {when(i.startedAt)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {i.postmortemUrl ? (
                      <a className="inline-flex min-h-11 items-center text-sm underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={i.postmortemUrl} rel="noopener noreferrer" target="_blank">
                        Postmortem
                      </a>
                    ) : null}
                    {i.status !== "resolved" && !i.tenantsNotified ? (
                      <ConfirmAction
                        label="Notify tenants"
                        title="Email all active tenant owners?"
                        description="This emails the owners of all active tenants about this incident. It can only be done once."
                        confirmLabel="Send notification"
                        disabled={busy === "n" + i.id}
                        onConfirm={() => void act("n" + i.id, () => call(`/api/super-admin/observability/incidents/${i.id}/notify-tenants`, "POST"), "Tenant owners notified.")}
                      />
                    ) : null}
                    {i.tenantsNotified ? <span className="text-sm text-muted-foreground">Tenants notified</span> : null}
                    {i.status !== "resolved" ? (
                      <ConfirmAction
                        label="Resolve"
                        title="Mark this incident resolved?"
                        description="The incident moves out of the active list and its end time is recorded."
                        confirmLabel="Mark resolved"
                        disabled={busy === i.id}
                        onConfirm={() => void act(i.id, () => call(`/api/super-admin/observability/incidents/${i.id}`, "PATCH", { status: "resolved" }), "Incident marked resolved.")}
                      />
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card data-slot="synthetic-checks">
        <CardHeader>
          <CardTitle>Synthetic checks</CardTitle>
          <CardDescription>Checkout, chat and diagnose run against the demo tenant every 5 minutes. Two consecutive failures page staff.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y divide-border/70">
            {(["checkout", "chat", "diagnose"] as const).map((t) => {
              const c = byType.get(t);
              const state = c?.lastResult === "pass" ? "Passing" : c?.lastResult === "fail" ? "Failing" : "No result yet";
              return (
                <li key={t} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                  <span className="font-medium">{LABEL[t]}</span>
                  <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground tabular-nums">
                    <Badge variant={c?.lastResult === "pass" ? "default" : c?.lastResult === "fail" ? "destructive" : "secondary"}>{state}</Badge>
                    {c && c.consecutiveFails > 0 ? <span>{c.consecutiveFails} in a row</span> : null}
                    <span>Last checked {when(c?.lastCheckedAt ?? null)}</span>
                    {c?.lastLatencyMs != null ? <span>{c.lastLatencyMs} ms</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      <Card data-slot="cost-anomalies">
        <CardHeader>
          <CardTitle>AI cost anomalies</CardTitle>
          <CardDescription>
            Raised by the hourly AI cost job (spend above 3x the trailing 7-day average). {open.length} awaiting review.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.alerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No cost anomalies have been raised.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border/70">
              {data.alerts.map((a) => (
                <li key={a.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                  <span>
                    <span className="font-medium">{a.tenantName}</span>{" "}
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {a.vendor}, {a.day}: {a.amount.toFixed(3)} vs baseline {a.baseline === null ? "n/a" : a.baseline.toFixed(3)}
                    </span>
                  </span>
                  {a.reviewed ? (
                    <Badge variant="secondary">Reviewed</Badge>
                  ) : (
                    <Button variant="outline" className={btn} disabled={busy === a.id} onClick={() => act(a.id, () => call(`/api/super-admin/observability/cost-alerts/${a.id}`, "POST"), "Cost alert marked reviewed.")}>
                      Mark reviewed
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Slot 3: Security - CSP violations (Module 14.4) */}
      <Card data-slot="security">
        <CardHeader>
          <CardTitle>Security</CardTitle>
          <CardDescription>Content-Security-Policy violations reported by browsers (counts only; no URLs, users or payloads are stored).</CardDescription>
        </CardHeader>
        <CardContent>
          {csp === null ? (
            <p className="text-sm text-muted-foreground">Violation counts are unavailable right now.</p>
          ) : (
            <>
              <p className="text-sm font-medium" data-testid="csp-violations-24h">
                CSP violations (last 24h): {csp.total}
              </p>
              {csp.byDirective.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-1 text-sm text-muted-foreground">
                  {csp.byDirective.map((d) => (
                    <li key={d.directive}>
                      <code>{d.directive}</code>: {d.count}
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="mt-2 text-xs text-muted-foreground">Individual reports are written to the structured server log as csp_violation events.</p>
            </>
          )}
        </CardContent>
      </Card>

      {/* Slot 4: Data Lifecycle - Retention stat-row (14.5); the Backup stat-row (14.6) goes in this SAME card. Slot 5 (Performance Budgets, 14.8) follows. */}
      <Card data-slot="data-lifecycle">
        <CardHeader>
          <CardTitle>Data lifecycle</CardTitle>
          <CardDescription>Daily retention sweep (SRS 5.15.1): chat 24 months, diagnoses 24 months (anonymized), audit log and impersonation sessions 7 years.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            <RetentionRow retention={retention} />
            <BackupRow backup={backup} />
          </div>
        </CardContent>
      </Card>

      {/* Slot 5: Performance Budgets (Module 14.8). Snapshot, not live: status is text + symbol, never colour alone. */}
      <Card data-slot="performance-budgets">
        <CardHeader>
          <CardTitle>Performance budgets</CardTitle>
          <CardDescription>
            SRS 5.9a.1 response-time budgets. Snapshot from {PERFORMANCE_SNAPSHOT.measuredAt}: {PERFORMANCE_SNAPSHOT.method}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y divide-border">
            {PERFORMANCE_SNAPSHOT.rows.map((r) => (
              <li key={r.surface} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2" data-testid="budget-row">
                <span className="flex flex-col">
                  <span className="text-sm font-medium">{r.surface}</span>
                  <span className="text-xs text-muted-foreground">
                    Target {r.target}. Hard ceiling: {r.ceiling}. {r.measured}
                  </span>
                </span>
                <span className={"inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold " + BUDGET_BADGE[r.status]}>
                  <span aria-hidden="true">{BUDGET_MARK[r.status]}</span>
                  {BUDGET_STATUS_LABEL[r.status]}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">Details and the load-test plan: docs/performance-budgets.md.</p>
        </CardContent>
      </Card>
    </div>
  );
}
