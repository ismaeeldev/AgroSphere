"use client";

import type { ReactNode } from "react";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

// Header block for storefront modals: a soft tinted icon tile, the title and the supporting sentence. Used inside <Dialog> so the title/description keep
// their accessible wiring. tone: "danger" for destructive confirmations, "brand" for ordinary account actions, "success" for a completed step.
const TONES = {
  danger: "bg-destructive/10 text-destructive ring-destructive/20",
  brand: "bg-primary/10 text-primary-ink ring-primary/20",
  success: "bg-success/15 text-success-ink ring-success/25",
} as const;

export function ModalHero({ icon, tone = "brand", title, description }: { icon: ReactNode; tone?: keyof typeof TONES; title: string; description?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <span className={cn("flex size-12 items-center justify-center rounded-2xl ring-1 [&>svg]:size-6 animate-in zoom-in-50 fade-in-0 duration-500 [animation-timing-function:cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:animate-none", TONES[tone])} aria-hidden="true">
        {icon}
      </span>
      <div className="space-y-1.5">
        <DialogTitle className="text-xl font-bold tracking-tight">{title}</DialogTitle>
        {description ? <DialogDescription className="text-[0.9375rem] leading-relaxed text-muted-foreground">{description}</DialogDescription> : null}
      </div>
    </div>
  );
}

/** Just the icon tile (for AlertDialog headers, which bring their own title/description parts). */
export function ModalIcon({ icon, tone = "brand" }: { icon: ReactNode; tone?: keyof typeof TONES }) {
  return (
    <span className={cn("flex size-12 items-center justify-center rounded-2xl ring-1 [&>svg]:size-6 animate-in zoom-in-50 fade-in-0 duration-500 [animation-timing-function:cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:animate-none", TONES[tone])} aria-hidden="true">
      {icon}
    </span>
  );
}
