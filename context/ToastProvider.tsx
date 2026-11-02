"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Toaster } from "sonner";
import { Loader2, CheckCircle2, AlertTriangle, Info } from "lucide-react";

// useSyncExternalStore (not setState-in-effect, which react-hooks/set-state-in-effect rejects):
// the <html> class list is an external store; the server snapshot is light (light-only at MVP).
function subscribeHtmlClass(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function useHtmlDarkMode(): boolean {
  return useSyncExternalStore(
    subscribeHtmlClass,
    () => document.documentElement.classList.contains("dark"),
    () => false
  );
}

// Toasts render top-right, same corner every interface's fixed-top nav (see
// .site-fixed-top-chrome, Module 1.6) occupies — measure the real nav element's
// height live (ResizeObserver, not a hardcoded px value) so this stays correct
// regardless of which interface's nav is mounted or how its content wraps.
function useTopChromeOffset(): number {
  const [offset, setOffset] = useState(16);

  useEffect(() => {
    const nav = document.querySelector(".site-fixed-top-chrome");
    if (!nav) return;

    const update = () => setOffset(nav.getBoundingClientRect().height + 16);
    update();

    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => observer.disconnect();
  }, []);

  return offset;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const isDark = useHtmlDarkMode();
  const topOffset = useTopChromeOffset();

  return (
    <>
      {children}
      <Toaster
        theme={isDark ? "dark" : "light"}
        position="top-right"
        offset={{ top: topOffset }}
        mobileOffset={{ top: topOffset }}
        icons={{
          loading: <Loader2 className="h-4 w-4 animate-spin text-secondary" />,
          success: <CheckCircle2 className="h-4 w-4 text-success" />,
          error: <AlertTriangle className="h-4 w-4 text-destructive" />,
          info: <Info className="h-4 w-4 text-muted-foreground" />,
        }}
        toastOptions={{
          duration: 4000,
          classNames: {
            toast: "bg-card border text-foreground",
            // text-foreground, not text-success-foreground: --success-foreground is white (it's the
            // text color FOR a solid bg-success fill), which is unreadable on this 10% success tint.
            // The checkmark icon carries the success color instead.
            success: "!bg-success/10 !border-success/30 !text-foreground",
            error: "!bg-destructive/10 !border-destructive/30 !text-destructive",
            info: "!bg-muted !text-foreground",
            loading: "!bg-card !border !text-foreground",
          },
        }}
      />
    </>
  );
}
