import type { ReactNode } from "react";

// 17.10 step 10.2: a named slot (above-content, below-content, below-details, main). Server component: the page passes the already-rendered blocks.
// Visitor rendering returns the blocks ONLY (nothing at all when empty); the editor additionally gets the slot wrapper and an insertion hint.
export function BlockSlot({ slot, editMode, children }: { slot: string; editMode: boolean; children?: ReactNode }) {
  if (!editMode) return <>{children}</>;
  return (
    <div data-cms-slot={slot} style={{ display: "contents" }}>
      {children}
    </div>
  );
}
