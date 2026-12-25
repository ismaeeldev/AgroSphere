import type { ReactNode } from "react";
import { lockedAttrs, type LockedKind } from "@/lib/cms/edit-attrs";

// 17.3: a live-data region (catalog grids, store numbers, bundles): selectable in the editor, never editable inline.
// Visitor rendering (`editMode` false) returns the children ONLY.
export function LockedBlock({ kind, editMode, children }: { kind: LockedKind; editMode: boolean; children: ReactNode }) {
  if (!editMode) return <>{children}</>;
  return (
    <div {...lockedAttrs(kind)} style={{ display: "contents" }}>
      {children}
    </div>
  );
}
