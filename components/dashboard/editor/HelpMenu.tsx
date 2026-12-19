"use client";

import Link from "next/link";
import { Bug, HelpCircle, Keyboard, LayoutList, Route } from "lucide-react";
import { useEditorFlowStore } from "@/stores/editorFlowStore";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { t } from "@/lib/editor/strings";

// Module 17.2 help menu: shortcuts, the classic editor (the always-available escape hatch) and report a problem. The tour entry arrives with 17.9.
export const CLASSIC_EDITOR_HREF = "/dashboard/settings/content";

export function HelpMenu({ onShortcuts, onReport }: { onShortcuts: () => void; onReport: () => void }) {
  const openTour = useEditorFlowStore((s) => s.setTourOpen);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("shell.help")} className={`${FOCUS_RING} h-9`} />}>
        <HelpCircle className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem onClick={onShortcuts}>
          <Keyboard aria-hidden="true" />
          {t("shell.help.shortcuts")}
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href={CLASSIC_EDITOR_HREF} />}>
          <LayoutList aria-hidden="true" />
          {t("shell.help.classic")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => openTour(true)}>
          <Route aria-hidden="true" />
          {t("shell.help.tour")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onReport}>
          <Bug aria-hidden="true" />
          {t("shell.help.report")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
