"use client";

import { MousePointerClick } from "lucide-react";
import { t } from "@/lib/editor/strings";
import type { PageKey } from "@/lib/cms/shared";
import { useEditorStore } from "@/stores/editorStore";
import { ImagePanel } from "./ImagePanel";
import { ContentPanel } from "./inline/ContentPanel";
import { BlockForm } from "./inspector/blocks";
import { CoreLists } from "./inspector/CoreLists";
import { InspectorHeader } from "./inspector/InspectorHeader";
import { InspectorTabs } from "./inspector/InspectorTabs";
import { StyleInspector } from "./inspector/StyleInspector";
import { LockedCard, StartHereCard } from "./EditorStates";

// Module 17.2 inspector: the right-hand, context-sensitive panel. Empty: the "Start here" card. With a selection: a sticky header (block icon, name and
// Page > Section > Field path) and Content / Style / Device tabs (UI polish 2). The panel is an accessible landmark for "Skip to inspector".
export function Inspector() {
  const selection = useEditorStore((s) => s.selection);
  const field = useEditorStore((s) => s.field);
  const lockedSel = useEditorStore((s) => s.lockedSel);
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  const isGlobal = (pageKey as string) === "global";
  return (
    <div id="editor-inspector" tabIndex={-1} aria-label={t("shell.inspector.title")} role="region" className="flex h-full min-h-0 flex-col overflow-y-auto outline-none">
      <InspectorHeader selection={lockedSel ? null : selection} field={field} pageKey={pageKey} />
      <div className="flex flex-col gap-4 p-4">
        {lockedSel ? (
          <div className="flex flex-col gap-3" data-testid="inspector-locked">
            <p className="text-sm font-medium">{t("locked.chip", { name: lockedSel })}</p>
            <LockedCard />
          </div>
        ) : selection ? (
          <div className="flex flex-col gap-4" data-testid="inspector-selection">
            {field ? <p className="sr-only">{t("shell.inspector.fieldLabel")}</p> : null}
            <InspectorTabs
              field={field}
              tabs={isGlobal ? ["content"] : ["content", "style", "device"]}
              panels={{
                content: (
                  <>
                    {field === "image" ? <ImagePanel sectionKey={selection} /> : <ContentPanel sectionKey={selection} />}
                    <CoreLists sectionKey={selection} />
                    <BlockForm sectionKey={selection} />
                    {isGlobal ? <p className="text-xs text-muted-foreground" data-testid="global-style-note">{t("global.outline.hint")}</p> : null}
                  </>
                ),
                style: <StyleInspector sectionKey={selection} part="style" />,
                device: <StyleInspector sectionKey={selection} part="device" />,
              }}
            />
          </div>
        ) : (
          <>
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <MousePointerClick className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {t("shell.inspector.empty")}
            </p>
            <StartHereCard />
          </>
        )}
      </div>
    </div>
  );
}
