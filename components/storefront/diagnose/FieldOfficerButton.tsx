"use client";

import Link from "next/link";
import { LifeBuoy } from "lucide-react";
import type { FieldOfficerCta } from "@/lib/diagnosis/cta";
import { cn } from "@/lib/utils";

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function FieldOfficerButton({ cta, prominent }: { cta: FieldOfficerCta; prominent?: boolean }) {
  if (!cta) return null; // no Nearby Help route and no support email: omit rather than render a broken link
  const className = cn(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold shadow-2xs backdrop-blur-xs transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none",
    prominent ? "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 hover:shadow-sm" : "border border-border/80 bg-background/80 text-foreground hover:border-primary/50 hover:bg-background hover:text-primary-ink hover:shadow-xs",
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
