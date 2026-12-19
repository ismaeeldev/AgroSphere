"use client";

import { Kbd } from "@/components/ui/kbd";
import { comboKeys, primaryCombo, type ShortcutAction } from "@/lib/editor/shortcuts";
import { useIsMac } from "../useIsMac";

// Module 17.2 primitive: the key caps for an action, read from the one shortcuts table (so tooltips, the dialog and the handler never drift).
export function ShortcutHint({ action, combo }: { action?: ShortcutAction; combo?: string }) {
  const isMac = useIsMac();
  const c = combo ?? (action ? primaryCombo(action) : "");
  if (!c) return null;
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      {comboKeys(c, isMac).map((k, i) => (
        <Kbd key={`${k}-${i}`}>{k}</Kbd>
      ))}
    </span>
  );
}
