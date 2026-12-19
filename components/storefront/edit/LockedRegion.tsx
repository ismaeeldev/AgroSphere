import type { ReactNode } from "react";

// 17.10 step 10.2: wraps the functional / live-data core of a Kind B or C page. Visitor rendering (`editMode` false) returns the children ONLY, so
// the HTML is identical to a page without the wrapper. In the editor it is a selectable, labelled, non-removable region.
export function LockedRegion({ regionId, label, editMode, children }: { regionId: string; label: string; editMode: boolean; children: ReactNode }) {
  if (!editMode) return <>{children}</>;
  return (
    <div data-cms-locked-region={regionId} data-cms-locked-label={label} style={{ display: "contents" }}>
      {children}
    </div>
  );
}
