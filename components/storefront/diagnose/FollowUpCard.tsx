"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ClipboardCheck, HelpCircle } from "lucide-react";
import type { FieldOfficerCta } from "@/lib/diagnosis/cta";
import { SAFETY_INTERVAL_FALLBACK, type FollowupResult, type FollowupState } from "@/lib/diagnosis/followup/shared";
import { cn } from "@/lib/utils";
import { FieldOfficerButton } from "./FieldOfficerButton";

// RAG-2 - guided follow-up under a diagnosis result: up to two short questions answered with big choice buttons, then refined
// advice from the store's own data. Plain short words (low-literacy users), 44px+ targets, labelled groups, focus moves to the
// new question, errors and progress announced politely. Renders nothing when the store has not switched the feature on.

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

type View =
  | { kind: "loading" }
  | { kind: "hidden" }
  | { kind: "ready"; state: FollowupState }
  | { kind: "ended"; message: string };

type Post = (body: Record<string, unknown>) => Promise<{ ok: true; state: FollowupState } | { ok: false; status: number; error: string; message: string }>;

const defaultPost: Post = async (body) => {
  try {
    const res = await fetch("/api/diagnose/followup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => null)) as (Partial<FollowupState> & { error?: string; message?: string }) | null;
    if (res.ok && j && (j.state === "asking" || j.state === "done")) return { ok: true, state: j as FollowupState };
    return { ok: false, status: res.status, error: j?.error ?? "error", message: j?.message ?? "Something went wrong. Please try again." };
  } catch {
    return { ok: false, status: 0, error: "network", message: "No connection. Please try again." };
  }
};

export function FollowUpCard({ requestId, cta, post = defaultPost }: { requestId: string; cta: FieldOfficerCta; post?: Post }) {
  const [view, setView] = useState<View>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  const focusAfterRender = useRef(false);

  // Move focus to the new question / the advice AFTER React has rendered it (a timer could fire before the new heading exists).
  useEffect(() => {
    if (focusAfterRender.current) {
      focusAfterRender.current = false;
      headingRef.current?.focus();
    }
  }, [view]);

  useEffect(() => {
    let cancelled = false;
    void post({ action: "start", requestId }).then((r) => {
      if (cancelled) return;
      if (r.ok) setView({ kind: "ready", state: r.state });
      else if (r.error === "followup_expired") setView({ kind: "ended", message: r.message });
      else setView({ kind: "hidden" }); // not enabled for this store / not available: show nothing
    });
    return () => {
      cancelled = true;
    };
  }, [requestId, post]);

  const answer = useCallback(
    async (questionId: string, value: string, nonce: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      const r = await post({ action: "answer", requestId, questionId, answer: value, nonce });
      busyRef.current = false;
      setBusy(false);
      if (r.ok) {
        focusAfterRender.current = true;
        setView({ kind: "ready", state: r.state });
      } else if (r.error === "followup_expired") setView({ kind: "ended", message: r.message });
      else if (r.error === "stale_state" || r.error === "wrong_step" || r.error === "already_done") {
        // Our copy of the state is out of date: re-sync from the server (idempotent start) instead of showing a dead end.
        const again = await post({ action: "start", requestId });
        if (again.ok) setView({ kind: "ready", state: again.state });
        else setError(r.message);
      } else setError(r.message);
    },
    [post, requestId],
  );

  if (view.kind === "loading" || view.kind === "hidden") return null;

  if (view.kind === "ended")
    return (
      <section aria-label="Extra help" className="rounded-2xl border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">{view.message}</p>
        <div className="mt-3"><FieldOfficerButton cta={cta} /></div>
      </section>
    );

  const s = view.state;
  if (s.state === "done") return <FollowUpResultView result={s.result} cta={cta} headingRef={headingRef} />;

  return (
    <section aria-labelledby="followup-title" className="rounded-2xl border border-border/80 bg-card/80 p-5 shadow-2xs backdrop-blur-xs" data-testid="followup-card">
      <p id="followup-title" className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        <div className="flex size-5 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary-ink shadow-2xs">
          <HelpCircle className="size-3.5" aria-hidden="true" />
        </div>
        Help us help you
      </p>
      <p className="mt-2 text-xs font-medium text-muted-foreground" role="status" aria-live="polite">
        Question <span className="font-mono font-semibold tabular-nums text-foreground">{s.step}</span> of <span className="font-mono font-semibold tabular-nums text-foreground">{s.total}</span>
      </p>
      <h3 ref={headingRef} tabIndex={-1} className={cn("mt-2 text-lg font-extrabold tracking-tight text-foreground", FOCUS)}>
        {s.question.text}
      </h3>
      <div role="group" aria-labelledby="followup-title" className="mt-3.5 grid gap-2.5">
        {s.question.options.map((o) => (
          <button
            key={o.value}
            type="button"
            disabled={busy}
            onClick={() => void answer(s.question.id, o.value, s.nonce)}
            className={cn(
              "flex min-h-12 w-full items-center justify-center rounded-xl border border-border/80 bg-background/80 px-4 py-2.5 text-base font-semibold text-foreground shadow-2xs backdrop-blur-xs transition-all duration-150 hover:border-primary/60 hover:bg-primary/5 hover:text-primary-ink hover:shadow-xs active:scale-[0.99] disabled:opacity-60 motion-reduce:transition-none",
              FOCUS,
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {error}
        </p>
      )}
      <div className="mt-4"><FieldOfficerButton cta={cta} /></div>
    </section>
  );
}

export function FollowUpResultView({ result, cta, headingRef }: { result: FollowupResult; cta: FieldOfficerCta; headingRef?: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <section aria-labelledby="followup-result-title" className="rounded-2xl border border-border/80 bg-card/80 p-5 shadow-2xs backdrop-blur-xs" data-testid="followup-result">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        <div className="flex size-5 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary-ink shadow-2xs">
          <ClipboardCheck className="size-3.5" aria-hidden="true" />
        </div>
        Advice for your field
      </p>
      <h3 id="followup-result-title" ref={headingRef} tabIndex={-1} className={cn("mt-2.5 break-words text-lg font-extrabold tracking-tight text-foreground", FOCUS)}>
        {result.headline}
      </h3>
      {result.products.length > 0 && (
        <ul className="mt-3.5 space-y-3">
          {result.products.map((p) => (
            <li key={p.id} className="rounded-xl border border-border/70 bg-card/70 p-4 shadow-2xs backdrop-blur-xs">
              <Link href={`/products/${p.id}`} className={cn("block rounded-md text-base font-bold text-foreground underline-offset-2 hover:underline hover:text-primary-ink transition-colors duration-150 motion-reduce:transition-none", FOCUS)}>
                {p.name}
              </Link>
              {p.dose ? (
                <p className="mt-1.5 text-sm text-foreground">
                  <span className="font-semibold">How much:</span> {p.dose}
                </p>
              ) : (
                <p className="mt-1.5 text-sm text-muted-foreground">This store has not set a dose. Ask a field officer.</p>
              )}
              {p.doseBasis && <p className="text-xs text-muted-foreground">{p.doseBasis}</p>}
              <p className="mt-1 text-sm text-foreground">
                <span className="font-semibold">Wait before harvest:</span> {p.safetyInterval ?? SAFETY_INTERVAL_FALLBACK}
              </p>
              {p.calculatorHref && (
                <Link href={p.calculatorHref} className={cn("mt-2 inline-flex min-h-11 items-center rounded-md text-sm font-semibold text-primary-ink underline underline-offset-2 hover:opacity-80 transition-opacity motion-reduce:transition-none", FOCUS)}>
                  Work out the exact amount
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {result.safetyNotes.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground" aria-label="Safety notes">
          {result.safetyNotes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <p role="note" className="mt-3.5 rounded-xl border border-warning/30 bg-warning/10 p-3.5 text-sm text-foreground shadow-2xs">
        {result.reminder}
      </p>
      <div className="mt-4"><FieldOfficerButton cta={cta} prominent /></div>
    </section>
  );
}
