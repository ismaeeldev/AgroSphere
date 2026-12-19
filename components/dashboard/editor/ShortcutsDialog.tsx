"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SHORTCUTS, SHORTCUT_GROUP_LABEL, comboKeys, type ShortcutGroup } from "@/lib/editor/shortcuts";
import { t } from "@/lib/editor/strings";
import { Kbd } from "@/components/ui/kbd";
import { useIsMac } from "./useIsMac";

// Module 17.2: the `?` dialog. Its rows come from the same table the key handler and the tooltips read.
const GROUPS: ShortcutGroup[] = ["edit", "move", "view", "publish"];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const isMac = useIsMac();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("shell.shortcuts.title")}</DialogTitle>
          <DialogDescription>{t("shell.shortcuts.body")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-2">
          {GROUPS.map((g) => (
            <section key={g} aria-label={t(SHORTCUT_GROUP_LABEL[g])} className="flex flex-col gap-2">
              <h3 className="font-heading text-sm font-semibold">{t(SHORTCUT_GROUP_LABEL[g])}</h3>
              <ul className="flex flex-col gap-1.5">
                {SHORTCUTS.filter((s) => s.group === g).map((s) => (
                  <li key={s.action} className="flex items-center justify-between gap-3 text-sm">
                    <span>{t(s.label)}</span>
                    <span className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
                      {s.combos.map((c) => (
                        <span key={c} className="inline-flex items-center gap-0.5">
                          {comboKeys(c, isMac).map((k, i) => (
                            <Kbd key={`${k}-${i}`}>{k}</Kbd>
                          ))}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
