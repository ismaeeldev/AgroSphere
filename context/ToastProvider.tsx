"use client";

import { useEffect, useState } from "react";
import { AppToaster } from "@/components/ui/AppToaster";

// Toasts are our own (lib/toast.tsx + components/ui/AppToaster.tsx + the .app-toast rules in globals.css): no toast library.
// The app is light-only, so there is one look, built from the theme tokens.

// Toasts render top-right, same corner every interface's fixed-top nav (see
// .site-fixed-top-chrome, Module 1.6) occupies — measure the real nav element's
// height live (ResizeObserver, not a hardcoded px value) so this stays correct
// regardless of which interface's nav is mounted or how its content wraps.
function useTopChromeOffset(): number {
  const [offset, setOffset] = useState(16);

  useEffect(() => {
    const nav = document.querySelector(".site-fixed-top-chrome, header.sticky");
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
  const topOffset = useTopChromeOffset();

  return (
    <>
      {children}
      <AppToaster topOffset={topOffset} />
    </>
  );
}
