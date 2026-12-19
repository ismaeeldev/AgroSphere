import type { BridgeToEditorMessage } from "@/lib/cms/editor-protocol";
import { t, type StringId } from "@/lib/editor/strings";
import { fieldLabel } from "@/lib/editor/selection-labels";
import type { PageKey } from "@/lib/cms/shared";
import { useEditorStore } from "@/stores/editorStore";
import { useInlineStore } from "./inlineStore";
import { commitField } from "./commitField";

/** Module 17.4: the editor side of the inline messages. edit-commit becomes an ordinary set-field command (history, autosave, dirty state all follow). */
export function handleInlineMessage(m: BridgeToEditorMessage): boolean {
  const st = useEditorStore.getState();
  const inline = useInlineStore.getState();
  switch (m.type) {
    case "edit-start": {
      const cur = st.doc.fields[m.payload.sectionKey]?.[m.payload.field] ?? "";
      inline.start(m.payload.sectionKey, m.payload.field, m.payload.max, cur);
      st.announce(t("inline.editing", { field: fieldLabel(st.pageKey as PageKey, m.payload.sectionKey, m.payload.field) }));
      return true;
    }
    case "text-edit":
      inline.preview(m.payload.sectionKey, m.payload.field, m.payload.value);
      return true;
    case "edit-commit": {
      inline.end();
      if (commitField(m.payload.sectionKey, m.payload.field, m.payload.value)) {
        st.announce(t("live.textEdited", { field: fieldLabel(st.pageKey as PageKey, m.payload.sectionKey, m.payload.field) }));
      }
      return true;
    }
    case "edit-cancel":
      inline.end();
      st.announce(t("inline.cancelled"));
      return true;
    default:
      return false;
  }
}

/** Copy the canvas bridge shows inside the page (lib/cms/editor-inline-edit.ts imports the dictionary directly); listed here so the strings test sees the use. */
export const BRIDGE_STRING_IDS = ["inline.left", "inline.limit", "inline.trimmed"] as const satisfies readonly StringId[];
