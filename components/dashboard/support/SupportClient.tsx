"use client";

import { useRef, useState } from "react";
import { FilterBar } from "@/components/shared/FilterBar";
import { NativeSelect } from "@/components/shared/NativeSelect";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LifeBuoy } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/dashboard/ui/Field";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/shared/EmptyState";
import { FormError } from "@/components/shared/FormError";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { useFormErrors } from "@/components/dashboard/forms/useFormErrors";
import { FilterChips } from "@/components/dashboard/lists/FilterChips";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { PriorityMark, STATUS_LABEL, StatusBadge, TypeBadge, fmtDate } from "@/components/support/TicketBits";
import { cn } from "@/lib/utils";
import type { TenantTicketRow } from "@/lib/support/tenant-service";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

// Module 13.4 - tenant-to-PLATFORM ticket channel (NOT the Module 9.4 storefront contact settings).
// The ticket list is server-rendered from the URL (?page=&pageSize=&q=&status=); changing a param re-renders the
// server page inside a transition, so the previous rows stay on screen (dimmed) until the next page arrives.
const SUBJECT_MAX = 150;
const BODY_MAX = 5000;
const STATUS_OPTIONS = ["open", "in_progress", "resolved", "closed", "reopened"] as const;

export function SupportClient({ initialRows, total = initialRows.length, loadError, priorityPlan, presetType, presetSubject, submitOnly = false }: { submitOnly?: boolean; presetType?: string; presetSubject?: string; initialRows: TenantTicketRow[]; total?: number; loadError: boolean; priorityPlan: boolean }) {
  const router = useRouter();
  const list = useUrlList({ statuses: STATUS_OPTIONS });
  const filtered = !!(list.q || list.status);
  const [type, setType] = useState(presetType ?? "platform_issue");
  const [subject, setSubject] = useState(presetSubject ?? "");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const errs = useFormErrors();
  const serverFields = errs.fields;
  const error = errs.formError;
  const [done, setDone] = useState<string | null>(null);
  const subjectErr = subject.trim().length > 0 && subject.trim().length < 3 ? "Subject needs at least 3 characters." : null;
  const bodyErr = body.trim().length > 0 && body.trim().length < 10 ? "Describe the issue in at least 10 characters." : null;
  const valid = subject.trim().length >= 3 && body.trim().length >= 10 && !busy;
  const dirty = (subject.trim().length > 0 && subject !== (presetSubject ?? "")) || body.trim().length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    errs.clear();
    setDone(null);
    try {
      const res = await fetch("/api/dashboard/support", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, subject, body }) });
      const j = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 429) {
          errs.setFormError("You have raised the maximum number of tickets for this hour. Please try again later.");
          toast.error("Ticket limit reached for this hour.");
        } else {
          // Module 14.2: validation errors render inline under the offending field; anything else is a toast + message.
          const mapped = errs.apply(j, { toastFallback: false });
          if (Object.keys(mapped.fields).length === 0) {
            const msg = j?.message ?? "Could not submit your ticket. Please try again.";
            errs.setFormError(msg);
            toast.error(msg);
          }
        }
      } else {
        setSubject("");
        setBody("");
        setDone("Ticket submitted. We will reply here and by email.");
        toast.success("Ticket submitted. We will reply here and by email.");
        router.refresh();
      }
    } catch {
      errs.setFormError("Network error. Please try again.");
      toast.error("Network error - your ticket was not sent. Please try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <UnsavedChangesGuard dirty={dirty && !busy} description="Your ticket has not been sent. Leave this page and discard what you wrote?" />
      <form onSubmit={submit} className="max-w-2xl" noValidate>
        <FormSectionCard
          id="support-ticket"
          title="Contact AgroSphere support"
          description={`For platform bugs, outages and billing. Questions from your own customers belong in Settings > Support contact.${priorityPlan ? " Your plan includes priority support (4 business hour target)." : " Standard response target is 24 business hours."}`}
        >
          <Field label="Type">
            {(p) => (
              <NativeSelect {...p} wrapperClassName="w-full" value={type} onChange={(e) => setType(e.target.value)}>
                <option value="platform_issue">Platform issue or bug</option>
                <option value="billing">Billing</option>
                <option value="tenant_support">Help using my store</option>
              </NativeSelect>
            )}
          </Field>
          <Field label="Subject" required error={subjectErr ?? serverFields.subject}>
            {(p) => <Input {...p} value={subject} maxLength={SUBJECT_MAX} onChange={(e) => { setSubject(e.target.value); errs.clearField("subject"); }} />}
          </Field>
          <Field label="Message" required error={bodyErr ?? serverFields.body} labelAside={<span className="text-xs tabular-nums text-muted-foreground">{body.length}/{BODY_MAX}</span>}>
            {(p) => <Textarea {...p} className="min-h-32" value={body} maxLength={BODY_MAX} onChange={(e) => { setBody(e.target.value); errs.clearField("body"); }} />}
          </Field>
          <div role="status" aria-live="polite" className="text-sm">
            {error && <FormError message={error} />}
            {done && <p className="text-sm text-foreground">{done}</p>}
          </div>
          <Button type="submit" className="min-h-11 min-w-36 self-start rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none" loading={busy} disabled={!valid && !busy} title={!valid && !busy ? "Add a subject and a message of at least 10 characters" : undefined}>
            {busy ? "Submitting…" : "Submit ticket"}
          </Button>
        </FormSectionCard>
      </form>

      {!submitOnly && <section aria-labelledby="sup-list" aria-busy={list.pending || undefined} className="flex flex-col gap-3.5">
        <h2 id="sup-list" className="text-sm font-semibold text-foreground">Your tickets</h2>
        {!loadError && (total > 0 || filtered) && (
          <FilterBar aria-label="Ticket filters" className="items-center rounded-xl border border-border/80 bg-card/70 p-3 shadow-2xs backdrop-blur-xs">
            <UrlSearchField list={list} label="Search tickets by subject" placeholder="Search subject" />
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              Status
              <NativeSelect
                value={list.status ?? ""}
                onChange={(e) => list.set({ status: e.target.value || null })}
                className="rounded-lg border-border/80 bg-background/80 shadow-2xs"
              >
                <option value="">All</option>
                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </NativeSelect>
            </label>
            <FilterChips
              chips={[...(list.q ? [{ key: "q", label: "Search", value: list.q }] : []), ...(list.status ? [{ key: "status", label: "Status", value: STATUS_LABEL[list.status] ?? list.status }] : [])]}
              onRemove={(k) => list.set({ [k]: null })}
              onClearAll={list.clearFilters}
            />
          </FilterBar>
        )}
        {loadError ? (
          <ListErrorPanel noun="tickets" onRetry={() => router.refresh()} />
        ) : initialRows.length === 0 ? (
          filtered ? (
            <EmptyState variant="filtered" icon={LifeBuoy} title="No tickets match" description="Try a different search or clear the filters." action={{ label: "Clear filters", onClick: list.clearFilters }} />
          ) : (
            <EmptyState icon={LifeBuoy} title="No tickets yet" description="When you contact support, your conversation appears here." />
          )
        ) : (
          <div className={cn("overflow-hidden rounded-xl border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs transition-opacity duration-150 motion-reduce:transition-none", list.pending && "opacity-60")}>
            <ul className="divide-y divide-border/60">
              {initialRows.map((t) => (
                <li key={t.id}>
                  <Link href={`/dashboard/support/${t.id}`} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 outline-none transition-colors duration-150 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={t.subject}>{t.subject}</span>
                    <TypeBadge type={t.type} />
                    <PriorityMark priority={t.priority} />
                    <StatusBadge status={t.status} />
                    <time className="font-mono text-xs tabular-nums text-muted-foreground" dateTime={t.createdAt}>{fmtDate(t.createdAt)}</time>
                  </Link>
                </li>
              ))}
            </ul>
            <UrlPagination total={total} page={list.page} pageSize={list.pageSize} />
          </div>
        )}
      </section>}
    </div>
  );
}
