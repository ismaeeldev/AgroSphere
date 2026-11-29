"use client";

import { useSyncExternalStore } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from "lucide-react";
import { dismiss, getServerToasts, getToasts, pauseToast, resumeToast, subscribeToasts, type ToastItem, type ToastKind } from "@/lib/toast";

// The toast list. Plain markup + the .app-toast rules in globals.css (theme tokens only), so the look is ours and consistent everywhere.
// useSyncExternalStore: updates are synchronous even when a toast is raised from inside a React transition.

const ICONS: Record<ToastKind, React.ReactNode> = {
  success: <CheckCircle2 className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
  error: <XCircle className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
  warning: <AlertTriangle className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
  info: <Info className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
  loading: <Loader2 className="size-[22px] animate-spin motion-reduce:animate-none" strokeWidth={2.1} aria-hidden="true" />,
};

function Toast({ t }: { t: ToastItem }) {
  return (
    <div
      role={t.kind === "error" ? "alert" : "status"}
      aria-live={t.kind === "error" ? "assertive" : "polite"}
      data-kind={t.kind}
      data-closing={t.closing || undefined}
      onMouseEnter={() => pauseToast(t.id)}
      onMouseLeave={() => resumeToast(t.id)}
      onFocus={() => pauseToast(t.id)}
      onBlur={() => resumeToast(t.id)}
      className="app-toast"
    >
      <span key={`${t.kind}-${t.rev}`} className="app-toast__icon" data-custom={t.icon ? "" : undefined} aria-hidden="true">
        {t.icon ?? ICONS[t.kind]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="app-toast__title">{t.title}</p>
        {t.description ? <div className="app-toast__desc">{t.description}</div> : null}
        {t.action ? (
          <button
            type="button"
            className="app-toast__action"
            onClick={() => {
              t.action?.onClick();
              dismiss(t.id);
            }}
          >
            {t.action.label}
          </button>
        ) : null}
      </div>
      <button type="button" className="app-toast__close" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>
        <X className="size-3.5" aria-hidden="true" />
      </button>
      {t.duration !== null ? <span key={`bar-${t.rev}`} className="app-toast__bar" style={{ animationDuration: `${t.duration}ms` }} aria-hidden="true" /> : t.kind === "loading" ? <span className="app-toast__bar app-toast__bar--busy" aria-hidden="true" /> : null}
    </div>
  );
}

export function AppToaster({ topOffset = 16 }: { topOffset?: number }) {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getServerToasts);
  return (
    <section aria-label="Notifications" className="app-toaster" style={{ top: topOffset }}>
      {[...toasts].reverse().map((t) => (
        <Toast key={t.id} t={t} />
      ))}
    </section>
  );
}
