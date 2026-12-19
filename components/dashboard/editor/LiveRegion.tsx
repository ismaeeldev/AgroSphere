"use client";

import { useEditorStore } from "@/stores/editorStore";

// Module 17.2 / 17.16 section 8.4: the ONE live region of the shell. Text only; the store already throttles announcements to 1 per 800 ms.
// Errors do not go through here: they use role="alert" where they appear.
export function LiveRegion() {
  const text = useEditorStore((s) => s.announcement.text);
  return (
    <div role="status" aria-live="polite" aria-atomic="true" data-testid="editor-live-region" className="sr-only">
      {text}
    </div>
  );
}
