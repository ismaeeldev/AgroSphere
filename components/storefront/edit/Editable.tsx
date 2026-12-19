import type { ElementType, ReactNode } from "react";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";

// 17.3: field primitives. They render EXACTLY the element they are given (`as`, default span) with the caller's props; the only difference in
// edit mode is the registry-derived data-cms-* attributes looked up from `edit` by field name. With `edit` undefined (every visitor) the
// attribute object is empty, so the output is byte-identical to the plain element. No state, no effects, nothing executable.
type EditableProps = { as?: ElementType; edit?: SectionEdit; field: string; children?: ReactNode } & Record<string, unknown>;

function Editable({ as, edit, field, children, ...rest }: EditableProps) {
  const Tag: ElementType = as ?? "span";
  return (
    <Tag {...rest} {...attrsFor(edit, field)}>
      {children}
    </Tag>
  );
}

/** A text / textarea / markdown field element. */
export function EditableText(props: EditableProps) {
  return <Editable {...props} />;
}
/** An element that shows an image field (the wrapper that stays when the image is missing). */
export function EditableImage(props: EditableProps) {
  return <Editable {...props} />;
}
/** A link/button element whose label is a field. */
export function EditableLink(props: EditableProps) {
  return <Editable {...props} />;
}
/** The root element of one list item (card, FAQ row, story). */
export function EditableItem(props: EditableProps) {
  return <Editable {...props} />;
}
