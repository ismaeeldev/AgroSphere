"use client";

import { useEffect, useState } from "react";
import { Info, X } from "lucide-react";
import { DEMO_DASHBOARD_NOTICE } from "@/lib/demo/constants";

// Module 15.4 (SRS 5.22.3): the demo tenant's dashboard disclosure. NEUTRAL informational tone (bg-muted text-muted-foreground),
// deliberately NOT the destructive treatment of the staging banner. Dismissible, but it reappears every new browser session
// (sessionStorage, not localStorage), so a returning visitor is always reminded the data resets.
const KEY = "agrosphere.demo-banner-dismissed";

export const DEMO_BANNER_KEY = KEY;

/** Session-scoped dismissal state shared by the md+ banner and the mobile strip. */
export function useDemoBannerHidden(): [boolean, () => void] {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads external browser storage after mount (SSR-safe)
      if (sessionStorage.getItem(KEY) === "1") setHidden(true);
    } catch {
      /* storage blocked: stay visible */
    }
  }, []);
  return [hidden, () => {
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
    setHidden(true);
  }];
}

export function DemoDisclosureBanner({ signupHref }: { signupHref: string }) {
  const [hidden, dismiss] = useDemoBannerHidden();
  return <DemoBannerView signupHref={signupHref} hidden={hidden} onDismiss={dismiss} />;
}

export function DemoBannerView({ signupHref, hidden = false, onDismiss }: { signupHref: string; hidden?: boolean; onDismiss: () => void }) {
  if (hidden) return null;
  return (
    <div role="status" data-demo-banner className="flex items-center gap-3 border-b bg-muted px-4 py-1.5 text-[13px] text-muted-foreground lg:px-8">
      <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        {DEMO_DASHBOARD_NOTICE}{" "}
        <a href={signupHref} className="inline-block py-2 font-medium text-foreground underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring md:py-0">
          Explore the real thing &rarr;
        </a>
      </p>
      <button
        type="button"
        aria-label="Dismiss demo notice for this session"
        onClick={onDismiss}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none md:h-8 md:w-8"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
