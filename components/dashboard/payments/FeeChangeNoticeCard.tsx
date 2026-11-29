"use client";

import { useState } from "react";
import { Info, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { FEE_COPY } from "@/lib/payments/fee-copy";
import { FEE_NOTICE_COOKIE } from "./fee-notice-cookie";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** The notice body. Rendered by the server (FeeChangeNotice) only when the dismissal cookie is absent, so there is no post-hydration pop-in. */
export function FeeChangeNoticeCard({ className }: { className?: string }) {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return (
    <div role="region" aria-label={FEE_COPY.notice.title} className={cn("flex items-start gap-3.5 rounded-xl border border-primary/25 bg-primary/10 p-4 shadow-2xs backdrop-blur-xs", className)}>
      <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-foreground">{FEE_COPY.notice.title}</p>
        <p className="mt-0.5 leading-relaxed text-muted-foreground">{FEE_COPY.notice.body}</p>
      </div>
      <button
        type="button"
        aria-label={FEE_COPY.notice.dismiss}
        onClick={() => {
          // One year, whole tenant host (Finance and Billing share it). Not HttpOnly: it is a UI preference, not a credential.
          document.cookie = `${FEE_NOTICE_COOKIE}=1; Path=/; Max-Age=31536000; SameSite=Lax`;
          setVisible(false);
        }}
        className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted/40 hover:text-foreground md:size-8 motion-reduce:transition-none", FOCUS_RING)}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
