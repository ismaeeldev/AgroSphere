import { HIGHLIGHT_FIELD, headlineWithHighlight } from "@/lib/editor/inline-fields";
import { useEditorStore } from "@/stores/editorStore";

/**
 * Module 17.4: the ONE way a text value from the canvas or the inspector becomes a command. The highlighted words are part of the headline, so changing them
 * rewrites the headline in the SAME history step (Undo reverts both); every other field is an ordinary set-field. `coalesceKey` merges rapid typing (700 ms).
 */
export function commitField(sectionKey: string, field: string, value: string, coalesceKey?: string): boolean {
  const st = useEditorStore.getState();
  if (field === HIGHLIGHT_FIELD) {
    const f = st.doc.fields[sectionKey] ?? {};
    const headline = headlineWithHighlight(f.headline ?? "", f.highlight ?? "", value);
    if (headline !== null) return st.dispatch({ type: "set-fields", key: sectionKey, fields: { highlight: value, headline }, coalesceKey: coalesceKey ?? `pair:${sectionKey}.highlight` });
  }
  return st.dispatch({ type: "set-field", key: sectionKey, field, value, ...(coalesceKey ? { coalesceKey } : {}) });
}
