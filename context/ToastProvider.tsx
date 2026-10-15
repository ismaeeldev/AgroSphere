"use client";

import { useEffect, useState } from "react";
import { Toaster } from "sonner";
import { Loader2, CheckCircle2, AlertTriangle, Info } from "lucide-react";

function useHtmlDarkMode(): boolean {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    setIsDark(root.classList.contains("dark"));

    const observer = new MutationObserver(() => {
      setIsDark(root.classList.contains("dark"));
    });
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return isDark;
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
            success: "!bg-success/10 !border-success/30 !text-success-foreground",
            error: "!bg-destructive/10 !border-destructive/30 !text-destructive",
            info: "!bg-muted !text-foreground",
            loading: "!bg-card !border !text-foreground",
          },
        }}
      />
    </>
  );
}
