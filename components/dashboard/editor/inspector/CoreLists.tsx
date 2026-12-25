"use client";

import { SECTION_INVENTORY, type PageKey } from "@/lib/cms/shared";
import { useEditorStore } from "@/stores/editorStore";
import { ListItemEditor } from "./ListItemEditor";

/** The registry lists (stat bubbles, cards, stories, questions...) of a CORE section as reorderable / addable / removable rows. Registry blocks render their own form. */
export function CoreLists({ sectionKey }: { sectionKey: string }) {
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  const spec = SECTION_INVENTORY[pageKey]?.find((s) => s.key === sectionKey);
  if (!spec || spec.lists.length === 0) return null;
  return (
    <div className="flex flex-col gap-4" data-testid="core-lists">
      {spec.lists.map((l) => <ListItemEditor key={l.key} sectionKey={sectionKey} spec={l} />)}
    </div>
  );
}
