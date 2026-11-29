"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmPrompt } from "@/components/platform/settings/ConfirmPrompt";

/**
 * Unsaved-edit guard: browser unload/refresh/close (beforeunload, same as ChatSettingsClient) plus in-app link clicks,
 * which open the project's confirm dialog instead of window.confirm. Render it next to an editor with `dirty`.
 */
export function UnsavedChangesGuard({
  dirty,
  description = "You have unsaved changes. Leave this page and discard them?",
}: {
  dirty: boolean;
  description?: string;
}) {
  const router = useRouter();
  const [href, setHref] = useState<string | null>(null);
  const bypass = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (bypass.current) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (a.origin === window.location.origin && a.pathname !== window.location.pathname) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setHref(a.pathname + a.search + a.hash);
      }
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  return (
    <ConfirmPrompt
      open={href !== null}
      onOpenChange={(o) => { if (!o) setHref(null); }}
      title="Unsaved changes"
      description={description}
      confirmLabel="Leave page"
      cancelLabel="Stay"
      destructive
      onConfirm={() => {
        const target = href;
        setHref(null);
        bypass.current = true;
        if (target) router.push(target);
      }}
    />
  );
}
