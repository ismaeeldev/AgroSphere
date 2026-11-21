"use client";

import Link from "next/link";
import { LifeBuoy } from "lucide-react";
import type { FieldOfficerCta } from "@/lib/diagnosis/cta";
import { cn } from "@/lib/utils";

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function FieldOfficerButton({ cta, prominent }: { cta: FieldOfficerCta; prominent?: boolean }) {
  if (!cta) return null; // no Nearby Help route and no support email: omit rather than render a broken link
  const className = cn(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold transition-colors motion-reduce:transition-none",
    prominent ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-border bg-background text-foreground hover:border-primary/50",
    FOCUS_RING,
  );
  const label = (
    <>
      <LifeBuoy className="size-4" aria-hidden="true" /> Talk to a field officer
    </>
  );
  return cta.kind === "nearby-help" ? (
    <Link href={cta.href} className={className}>{label}</Link>
  ) : (
    <a href={cta.href} className={className}>{label}</a>
  );
}
