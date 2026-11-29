"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NativeSelect } from "@/components/shared/NativeSelect";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, Megaphone } from "lucide-react";
import { toast } from "@/lib/toast";
import { DataTable } from "@/components/shared/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ConfirmPrompt } from "./ConfirmPrompt";
import type { AnnouncementDTO, Severity } from "@/lib/platform-settings/announcements";
const SEVERITIES = ["info", "warning", "critical"] as const; // client-safe copies (the lib module imports the DB client)
const TITLE_MAX = 80;
const BODY_MAX = 600;
import { api, failToast, fmtDate } from "./api";

export const SEVERITY_CLASS: Record<Severity, string> = { info: "bg-primary/20 text-primary-ink", warning: "bg-warning/20 text-warning-ink", critical: "bg-destructive/20 text-destructive" };
export const CRITICAL_NOTE = "Tenants cannot dismiss a critical banner. It stays visible until it ends or you end it here.";
// Row status from the real window, not just the flag: an "active" row past its end date is not showing to anyone.
export function announcementState(a: { isActive: boolean; startDate: string; endDate: string }, now = Date.now()): { label: string; live: boolean } {
  if (!a.isActive) return { label: "Ended", live: false };
  const s = new Date(a.startDate).getTime();
  const e = new Date(a.endDate).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return { label: "Active", live: true };
  if (now < s) return { label: "Scheduled", live: false };
  if (now >= e) return { label: "Expired", live: false };
  return { label: "Live now", live: true };
}
const toLocalInput = (iso: string) => iso.slice(0, 16);
interface Form { id: string | null; title: string; body: string; severity: Severity; startDate: string; endDate: string; targetPlan: string; isActive: boolean }
const blank = (): Form => ({ id: null, title: "", body: "", severity: "info", startDate: new Date().toISOString().slice(0, 16), endDate: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 16), targetPlan: "", isActive: true });

export function AnnouncementsClient() {
  const [rows, setRows] = useState<AnnouncementDTO[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [form, setForm] = useState<Form | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggling = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const newRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  const load = useCallback(async () => {
    setState("loading");
    const r = await api<{ rows: AnnouncementDTO[] }>("/api/super-admin/settings/announcements", "GET");
    if (r.ok) {
      setRows(r.data.rows);
      setState("ready");
    } else setState("error");
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const formOpen = form !== null;
  useEffect(() => {
    if (formOpen) titleRef.current?.focus();
    else if (wasOpen.current) newRef.current?.focus(); // return focus to the trigger when the form closes
    wasOpen.current = formOpen;
  }, [formOpen]);

  const set = (p: Partial<Form>) => {
    setForm((f) => (f ? { ...f, ...p } : f));
    setDirty(true);
  };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    const startMs = new Date(form.startDate + "Z").getTime();
    const endMs = new Date(form.endDate + "Z").getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      const m = "Enter a valid start and end date.";
      setErr(m);
      toast.error(m);
      return;
    }
    if (endMs <= startMs) {
      const m = "The end date must be after the start date.";
      setErr(m);
      toast.error(m);
      return;
    }
    setBusy(true);
    setErr(null);
    const payload = { title: form.title, body: form.body, severity: form.severity, startDate: new Date(startMs).toISOString(), endDate: new Date(endMs).toISOString(), targetPlan: form.targetPlan || null, isActive: form.isActive };
    const r = form.id ? await api(`/api/super-admin/settings/announcements/${form.id}`, "PATCH", payload) : await api("/api/super-admin/settings/announcements", "POST", payload);
    setBusy(false);
    if (r.ok) {
      toast.success(form.id ? "Announcement updated." : "Announcement published.");
      setForm(null);
      setDirty(false);
      void load();
    } else {
      setErr(r.message);
      failToast(r);
    }
  }
  async function toggle(a: AnnouncementDTO) {
    if (toggling.current) return;
    toggling.current = true;
    setTogglingId(a.id);
    const r = await api(`/api/super-admin/settings/announcements/${a.id}`, "PATCH", { isActive: !a.isActive });
    toggling.current = false;
    setTogglingId(null);
    if (r.ok) {
      toast.success(a.isActive ? `"${a.title}" ended.` : `"${a.title}" is live again.`);
      void load();
    } else {
      setErr(r.message);
      failToast(r);
    }
  }
  function cancel() {
    if (dirty) { setDiscardOpen(true); return; }
    closeForm();
  }
  function closeForm() {
    setDiscardOpen(false);
    setForm(null);
    setDirty(false);
    setErr(null);
  }

  const columns = useMemo<ColumnDef<AnnouncementDTO, unknown>[]>(
    () => [
      { accessorKey: "title", header: "Title", cell: ({ row }) => <span className="block max-w-xs truncate font-medium" title={row.original.title}>{row.original.title}</span> },
      { id: "sev", header: "Severity", cell: ({ row }) => <Badge variant="outline" className={cn("capitalize", SEVERITY_CLASS[row.original.severity])}>{row.original.severity}</Badge> },
      { id: "range", header: "Dates", cell: ({ row }) => `${fmtDate(row.original.startDate)} to ${fmtDate(row.original.endDate)}` },
      { id: "plan", header: "Target", cell: ({ row }) => row.original.targetPlan ?? "All plans" },
      {
        id: "active",
        header: "Status",
        cell: ({ row }) => {
          const st = announcementState(row.original);
          return (
            <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm">
              <span className={cn("size-2 rounded-full", st.live ? "bg-secondary" : "bg-muted-foreground")} aria-hidden="true" />
              {st.label}
            </span>
          );
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="min-h-11"
              aria-label={`Edit ${row.original.title}`}
              onClick={() => {
                setErr(null);
                setDirty(false);
                setForm({ id: row.original.id, title: row.original.title, body: row.original.body, severity: row.original.severity, startDate: toLocalInput(row.original.startDate), endDate: toLocalInput(row.original.endDate), targetPlan: row.original.targetPlan ?? "", isActive: row.original.isActive });
              }}
            >
              Edit
            </Button>
            <Button variant="outline" className="min-h-11" aria-label={`${row.original.isActive ? "End now" : "Reactivate"} ${row.original.title}`} disabled={togglingId !== null} onClick={() => void toggle(row.original)}>
              {togglingId === row.original.id && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              {row.original.isActive ? "End now" : "Reactivate"}
            </Button>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [togglingId]
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Banners shown in every matching tenant dashboard. Critical banners cannot be dismissed by tenants; you can always end one here.</p>
        {!form && (
          <Button
            ref={newRef}
            className="min-h-11"
            onClick={() => {
              setErr(null);
              setForm(blank());
            }}
          >
            New announcement
          </Button>
        )}
      </div>
      {err && !form && (
        <p className="text-sm text-destructive" role="alert">
          {err}
        </p>
      )}
      {form && (
        <form onSubmit={save} className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4" aria-label="Announcement form">
          <div className="flex flex-col gap-2">
            <Label htmlFor="an-title">Title ({form.title.length}/{TITLE_MAX})</Label>
            <Input id="an-title" ref={titleRef} required maxLength={TITLE_MAX} value={form.title} onChange={(e) => set({ title: e.target.value })} className="min-h-11" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="an-body">Message (plain text, {form.body.length}/{BODY_MAX})</Label>
            <Textarea id="an-body" required maxLength={BODY_MAX} value={form.body} onChange={(e) => set({ body: e.target.value })} />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Severity</legend>
            <div role="radiogroup" aria-label="Severity" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              {SEVERITIES.map((s) => (
                <label key={s} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-md text-sm font-medium capitalize focus-within:ring-2 focus-within:ring-ring", form.severity === s ? SEVERITY_CLASS[s] + " ring-1 ring-current" : "text-muted-foreground")}>
                  <input type="radio" name="severity" value={s} checked={form.severity === s} onChange={() => set({ severity: s })} className="sr-only" />
                  {s}
                </label>
              ))}
            </div>
            {form.severity === "critical" && (
              <p className="text-sm text-destructive" role="note">
                Post the same notice on the public status page yourself (it is not posted automatically). {CRITICAL_NOTE}
              </p>
            )}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="an-start">Starts (UTC)</Label>
              <Input id="an-start" type="datetime-local" required value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} className="min-h-11" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="an-end">Ends (UTC)</Label>
              <Input id="an-end" type="datetime-local" required value={form.endDate} onChange={(e) => set({ endDate: e.target.value })} className="min-h-11" />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="an-plan">Target plan</Label>
            <NativeSelect id="an-plan" value={form.targetPlan} onChange={(e) => set({ targetPlan: e.target.value })} className="min-h-11 rounded-md border border-input bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring">
              <option value="">All plans</option>
              <option value="startup">Startup</option>
              <option value="standard">Standard</option>
              <option value="business">Business</option>
            </NativeSelect>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} className="h-5 w-5 cursor-pointer accent-primary" />
            Active (untick to pull the banner early)
          </label>
          {err && (
            <p className="text-sm text-destructive" role="alert">
              {err}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              Save
            </Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {state === "error" ? (
        <div className="flex items-center gap-3 text-sm text-destructive" role="alert">
          Could not load announcements.
          <Button variant="outline" className="min-h-11" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : (
        <DataTable columns={columns} data={rows} isLoading={state === "loading"} getRowId={(r) => r.id} emptyState={{ icon: Megaphone, title: "No announcements yet", description: "Create one to show a banner in tenant dashboards." }} />
      )}
      <ConfirmPrompt
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title="Discard unsaved changes?"
        description="This announcement has not been saved. Your edits will be lost."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        destructive
        onConfirm={closeForm}
      />
    </div>
  );
}
