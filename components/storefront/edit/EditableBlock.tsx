import type { CSSProperties, ReactNode } from "react";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { blockStyleProps } from "@/lib/storefront/block-style";

// 17.3: wraps one renderable block. Visitor rendering (`edit` undefined) returns the children ONLY: zero extra DOM, no attributes.
// Edit mode renders a `display:contents` wrapper (no geometry, so margins/flex/grid of the children are unaffected) carrying the registry-derived data-cms-* attributes.
// 17.7 / 17.8: when the block has a non-empty validated `style` and/or a `deviceVisibility` with a hidden device, the children are additionally wrapped in ONE div carrying the
// token classes + `--blk-*` custom properties (blockStyleProps). With NULL/{} style and all devices visible nothing is added, so the HTML is byte-identical to before.
export function EditableBlock({ edit, style, deviceVisibility, tenantId, children }: { edit?: SectionEdit; style?: unknown; deviceVisibility?: unknown; tenantId?: string; children: ReactNode }) {
  const props = blockStyleProps(style, { deviceVisibility, tenantId });
  let inner: ReactNode = children;
  if (props) {
    const vars = Object.keys(props.vars).length > 0 ? (props.vars as CSSProperties) : undefined;
    inner = (
      <div className={props.className || undefined} style={vars} {...props.attrs}>
        {children}
      </div>
    );
  }
  if (!edit) return <>{inner}</>;
  return (
    <div {...edit.block} style={{ display: "contents" }}>
      {inner}
    </div>
  );
}
