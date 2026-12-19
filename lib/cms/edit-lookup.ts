// Module 17 step 3: the tiny, dependency-free part of the edit-mode attribute plumbing. This is the ONLY edit-mode module that may be imported by
// storefront components (some of which are client components): it must never import the registry or any other module, so visitors' client
// bundles stay unchanged. The attribute maps themselves are built on the server by lib/cms/edit-attrs.ts, only in edit mode.
export type EditAttrs = Record<string, string>;
export type SectionEdit = {
  /** Attributes of the section wrapper (`data-cms-block`, page, section, block type). */
  block: EditAttrs;
  /** Attributes per field name: "headline", "eyebrow", "list:items:0:title", "item:items:0". */
  fields: Record<string, EditAttrs>;
};

/** `{}` for visitors (edit undefined) and for unknown fields. */
export function attrsFor(edit: SectionEdit | undefined, name: string): EditAttrs {
  return (edit && Object.hasOwn(edit.fields, name) ? edit.fields[name] : undefined) ?? {};
}
