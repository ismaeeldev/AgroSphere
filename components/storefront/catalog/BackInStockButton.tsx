"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Check, Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { actionSuccess } from "@/lib/storefront/action-toast";
import { cn } from "@/lib/utils";
import { TOAST_DURATION } from "@/lib/toasts";
import { BACK_IN_STOCK_UPGRADE_MESSAGE } from "@/lib/storefront/catalog-copy";
import { cancelBackInStockAction, requestBackInStockAction } from "@/app/(storefront)/products/actions";

// Module 12.5 (SRS 3.14.8, Standard+): account-only stock watch (supersedes 7.3's guest email form).
// Guest -> /login with a return path. Opted-in -> disabled "You'll be notified" + "Cancel notification".
// Double opt-in is a server-side no-op success. Failure shows an inline text-destructive message and
// leaves the button in its pre-click state. The plan gate is re-verified server-side.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const BUTTON =
  "inline-flex max-w-full items-center justify-center gap-3 px-6 sm:px-8 min-h-14 py-2 rounded-full bg-primary-glass text-white text-base sm:text-lg font-bold text-center shadow-lg hover:bg-primary-glass/90 transition-colors motion-reduce:transition-none disabled:opacity-70";

export function BackInStockButton({
  productId,
  enabled,
  isCustomer,
  initialWatching = false,
  accountEmail,
  className,
}: {
  productId: string;
  enabled: boolean;
  isCustomer: boolean;
  initialWatching?: boolean;
  /** The signed-in customer's account email: shown in the lightweight confirmation step (12.5). */
  accountEmail?: string;
  className?: string;
}) {
  const router = useRouter();
  const [watching, setWatching] = useState(initialWatching);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Focus follows the flow: the trigger unmounts when the confirm step opens, so move focus to its primary action.
  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  function signIn() {
    toast.info("Sign in to get back-in-stock alerts.", { duration: TOAST_DURATION.info });
    router.push(`/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }

  function run(kind: "request" | "cancel") {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const r = kind === "request" ? await requestBackInStockAction({ productId }) : await cancelBackInStockAction({ productId });
        if (r.ok) {
          setConfirming(false);
          setWatching(kind === "request");
          if (kind === "request") toast.success("You'll be emailed when this is back in stock.", { duration: TOAST_DURATION.success });
          else actionSuccess("Back-in-stock notification cancelled.", "bell");
          return;
        }
        if ("error" in r && r.error === "sign_in_required") return signIn();
        if ("error" in r && r.error === "plan_upgrade_required") return void toast.info(r.message, { duration: TOAST_DURATION.info });
        if ("error" in r && (r.error === "in_stock" || r.error === "not_available")) router.refresh();
        setError("error" in r && (r.error === "rate_limited" || r.error === "cap_reached") && r.message ? r.message : "Couldn't save your request - try again");
      } catch {
        setError("Couldn't save your request - try again");
      }
    });
  }

  function onClick() {
    if (!enabled) return void toast.info(BACK_IN_STOCK_UPGRADE_MESSAGE, { duration: TOAST_DURATION.info });
    if (!isCustomer) return signIn();
    if (accountEmail && !confirming) return setConfirming(true);
    run("request");
  }

  return (
    <div className={cn("flex flex-col items-start gap-2", className)}>
      {watching ? (
        <>
          <button type="button" disabled aria-disabled="true" className={cn(BUTTON, FOCUS_RING)}>
            <Check className="size-6 shrink-0" aria-hidden="true" />
            You&apos;ll be notified
          </button>
          <button
            type="button"
            onClick={() => run("cancel")}
            disabled={pending}
            aria-busy={pending}
            className={cn("inline-flex min-h-11 items-center gap-2 rounded px-2 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground", FOCUS_RING)}
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            Cancel notification
          </button>
        </>
      ) : confirming ? (
        <div className="flex flex-col items-start gap-2" role="group" aria-label="Confirm back-in-stock notification">
          <p className="text-sm text-foreground">We&apos;ll email you at <strong>{accountEmail}</strong> when this is back in stock.</p>
          <div className="flex flex-wrap items-center gap-2">
            <button ref={confirmRef} type="button" onClick={() => run("request")} disabled={pending} aria-busy={pending} className={cn(BUTTON, FOCUS_RING)}>
              {pending ? <Loader2 className="w-6 h-6 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <BellRing className="w-6 h-6" aria-hidden="true" />}
              Confirm
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={pending} className={cn("inline-flex min-h-11 items-center rounded px-2 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground", FOCUS_RING)}>
              Not now
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={onClick} disabled={pending} aria-busy={pending} className={cn(BUTTON, FOCUS_RING)}>
          {pending ? <Loader2 className="w-6 h-6 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <BellRing className="w-6 h-6" aria-hidden="true" />}
          Notify me when back in stock
        </button>
      )}
      <p role="status" aria-live="polite" className={error ? "text-sm font-medium text-destructive" : "sr-only"}>
        {error ?? (watching ? "You will be emailed when this is back in stock." : "")}
      </p>
    </div>
  );
}
