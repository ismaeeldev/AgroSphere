"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, Leaf, LifeBuoy, PackageSearch, RefreshCcw, ShieldCheck } from "lucide-react";
import { AddToCartButton } from "@/components/storefront/catalog/AddToCartButton";
import { DIAGNOSIS_MESSAGES } from "@/lib/diagnosis/config";
import type { FieldOfficerCta } from "@/lib/diagnosis/cta";
import type { DiagnosisAboveResponse, DiagnosisBelowResponse, DiagnosisTreatmentDTO } from "@/lib/diagnosis/service";
import type { DiagnosisProductDTO } from "@/lib/diagnosis/match";
import { cn } from "@/lib/utils";

// Module 11.3 - adapted from the chatbot's ScanResult card structure (Detected Issue card, Recommendation block,
// mini product card, Retake action) and wired to the REAL response. THREE result states, chosen by
// `belowConfidenceThreshold` BEFORE any product markup: the below-threshold component never receives product or
// confidence props at all (the server response has neither), so it has nothing it could render.
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function FieldOfficerButton({ cta, prominent }: { cta: FieldOfficerCta; prominent?: boolean }) {
  if (!cta) return null; // no Nearby Help route and no support email: omit rather than render a broken link
  const className = cn(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold transition-colors motion-reduce:transition-none",
    prominent ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-border bg-background text-foreground hover:border-primary/50 hover:text-primary",
    FOCUS_RING,
  );
  const label = (
    <>
      <LifeBuoy className="size-4" aria-hidden="true" /> Talk to a Field Officer
    </>
  );
  return cta.kind === "nearby-help" ? (
    <Link href={cta.href} className={className}>{label}</Link>
  ) : (
    <a href={cta.href} className={className}>{label}</a>
  );
}

function Treatment({ t }: { t: DiagnosisTreatmentDTO }) {
  const groups: [string, string[]][] = [
    ["Treatment", t.chemical],
    ["Biological options", t.biological],
    ["Prevention", t.prevention],
  ];
  const any = t.description || groups.some(([, l]) => l.length > 0);
  return (
    <section aria-label="Treatment guidance" className="rounded-2xl border border-border bg-card p-4">
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        <ShieldCheck className="size-3.5" aria-hidden="true" /> Guidance
      </h3>
      {!any && <p className="text-sm text-muted-foreground">No treatment guidance is available for this result. A field officer can advise you.</p>}
      {t.description && <p className="text-sm leading-relaxed text-foreground">{t.description}</p>}
      {groups.map(([title, list]) =>
        list.length > 0 ? (
          <div key={title} className="mt-3">
            <p className="text-xs font-semibold text-muted-foreground">{title}</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-foreground">
              {list.map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          </div>
        ) : null,
      )}
    </section>
  );
}

function ProductCard({ p }: { p: DiagnosisProductDTO }) {
  let price = `${p.price} ${p.currency}`;
  try {
    price = new Intl.NumberFormat(undefined, { style: "currency", currency: p.currency }).format(Number(p.price));
  } catch {
    /* unknown currency code: keep the plain form */
  }
  return (
    <div className="rounded-2xl border border-accent/30 bg-card p-3 shadow-xs">
      <Link href={`/products/${p.id}`} className={cn("group flex items-center gap-4 rounded-xl", FOCUS_RING)}>
        <div className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-muted">
          {p.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote tenant product image
            <img src={p.image} alt="" width={64} height={64} loading="lazy" className="size-full object-cover" />
          ) : (
            <Leaf className="absolute inset-0 m-auto size-6 text-muted-foreground/40" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-sm font-bold text-foreground">{p.name}</h4>
          <p className="line-clamp-1 text-xs text-muted-foreground">{p.categoryName}</p>
          <p className="mt-1 text-sm font-extrabold tabular-nums text-foreground">{price}</p>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
      </Link>
      <AddToCartButton productId={p.id} variant="hero" className="mt-3 h-12 w-full text-base" />
    </div>
  );
}

function Header({ name, children }: { name: string | null; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        <AlertTriangle className="size-3.5" aria-hidden="true" /> Detected issue
      </h3>
      <p className="mt-2 text-xl font-extrabold text-foreground">{name ?? "No specific disease identified"}</p>
      {children}
    </div>
  );
}

export function DiagnoseResultAbove({ result, cta, onReset }: { result: DiagnosisAboveResponse; cta: FieldOfficerCta; onReset: () => void }) {
  const [showScore, setShowScore] = useState(false);
  const hasMatch = result.products.length > 0;
  return (
    <div className="space-y-4">
      <Header name={result.disease.name}>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-success/20 px-3 text-xs font-semibold text-foreground">
            <span className="size-2 rounded-full bg-success" aria-hidden="true" />
            {result.confidence.label}
          </span>
          <button
            type="button"
            onClick={() => setShowScore((s) => !s)}
            aria-expanded={showScore}
            className={cn("min-h-11 rounded-md px-2 text-xs text-muted-foreground underline-offset-2 hover:underline", FOCUS_RING)}
          >
            {showScore ? "Hide score" : "Show score"}
          </button>
          {showScore && <span className="text-xs tabular-nums text-muted-foreground">{result.confidence.percent}% match</span>}
        </div>
      </Header>
      <Treatment t={result.treatment} />
      {hasMatch ? (
        <section aria-label="Recommended products" className="space-y-3">
          <div className="flex items-center gap-2 px-1">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Recommended from this store</span>
          </div>
          {result.products.map((p) => <ProductCard key={p.id} p={p} />)}
        </section>
      ) : (
        <section aria-label="No product match" className="rounded-2xl border border-dashed border-border bg-muted/40 p-5 text-center">
          <PackageSearch className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-foreground">{DIAGNOSIS_MESSAGES.noMatch}</p>
          <div className="mt-3 flex justify-center"><FieldOfficerButton cta={cta} prominent /></div>
        </section>
      )}
      <Actions onReset={onReset} />
    </div>
  );
}

export function DiagnoseResultBelow({ result, cta, onReset }: { result: DiagnosisBelowResponse; cta: FieldOfficerCta; onReset: () => void }) {
  // No product, no confidence value, no score toggle: the response contains none of them.
  return (
    <div className="space-y-4">
      <Header name={result.disease.name}>
        <div className="mt-3">
          <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-warning/20 px-3 text-xs font-semibold text-foreground">
            <span className="size-2 rounded-full bg-warning" aria-hidden="true" />
            Lower confidence
          </span>
        </div>
      </Header>
      <div role="note" className="rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm text-foreground">
        <p>{DIAGNOSIS_MESSAGES.lowConfidence}.</p>
        <div className="mt-3"><FieldOfficerButton cta={cta} prominent /></div>
      </div>
      <Treatment t={result.treatment} />
      <Actions onReset={onReset} />
    </div>
  );
}

export function DiagnoseErrorCard({ message, cta, onReset }: { message: string; cta: FieldOfficerCta; onReset: () => void }) {
  return (
    <div className="space-y-4">
      <div role="alert" className="rounded-2xl border border-destructive/40 bg-card p-5">
        <p className="flex items-center gap-2 text-sm font-semibold text-destructive"><AlertTriangle className="size-4" aria-hidden="true" /> We could not complete the scan</p>
        <p className="mt-2 text-sm text-foreground">{message}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={onReset} className={cn("inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary/90", FOCUS_RING)}>
            <RefreshCcw className="size-4" aria-hidden="true" /> Try again
          </button>
          <FieldOfficerButton cta={cta} />
        </div>
      </div>
    </div>
  );
}

function Actions({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex">
      <button
        type="button"
        onClick={onReset}
        className={cn("inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-background px-6 text-sm font-semibold text-foreground hover:border-primary/50 hover:text-primary", FOCUS_RING)}
      >
        <RefreshCcw className="size-4" aria-hidden="true" /> Scan another photo
      </button>
    </div>
  );
}
