"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

// SF3: PWA plumbing for the storefront (the manifest already exists, SF-C).
//  - registers /sw.js (offline fallback page only, see public/sw.js) in production builds;
//  - InstallAppLink renders NOTHING until the browser says the app is installable (beforeinstallprompt), then a quiet footer
//    button; it is never a popup, and it disappears once installed.

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const register = () => void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}

export function InstallAppLink({ className }: { className?: string }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const sync = () => setAvailable(deferred !== null);
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);
  if (!available) return null;
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        const ev = deferred;
        if (!ev) return;
        await ev.prompt();
        await ev.userChoice.catch(() => undefined);
        deferred = null;
        listeners.forEach((l) => l());
      }}
    >
      <Download className="mr-2 size-4" aria-hidden="true" />
      Install this store as an app
    </button>
  );
}
