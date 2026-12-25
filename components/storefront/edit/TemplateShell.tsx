import type { ReactNode } from "react";
import type { PageKey } from "@/lib/cms/shared";
import { BlockSlot } from "./BlockSlot";
import { LockedRegion } from "./LockedRegion";
import { EditModeBridgeLoader } from "./EditModeBridgeLoader";
import { SlotBlocks } from "./SlotBlocks";

// 17.10 10.3a/b: the shared frame of a Kind B page: [bridge] + above-content slot + the locked data region + below-content slot.
// SERVER component. Visitor rendering (`editMode` false) is BlockSlot/LockedRegion passthrough = the children only, so a page wrapped in this shell
// has byte-identical HTML. The slot contents (`above` / `below`) are the already-rendered owner blocks (none exist until the 17.12 block renderer
// feeds them); the data region is never given to a slot.
// 17.10 10.3d: the same parts as separate nodes, for a page whose frame (padding / banner) lives inside a client view that must keep its markup
// byte-identical (the cart): the page renders [bridge] + LockedRegion(core) and hands `above` / `below` into the view at the right spot.
export function templateSlots({ pageKey, editMode, tenantId, above, below }: { pageKey: PageKey; editMode: boolean; tenantId?: string; above?: ReactNode; below?: ReactNode }) {
  return {
    bridge: editMode ? <EditModeBridgeLoader pageKey={pageKey} buildId={process.env.NEXT_PUBLIC_BUILD_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"} /> : null,
    above: <BlockSlot slot="above-content" editMode={editMode}>{above}{tenantId && <SlotBlocks pageKey={pageKey} slot="above-content" tenantId={tenantId} editMode={editMode} />}</BlockSlot>,
    below: <BlockSlot slot="below-content" editMode={editMode}>{below}{tenantId && <SlotBlocks pageKey={pageKey} slot="below-content" tenantId={tenantId} editMode={editMode} />}</BlockSlot>,
  };
}

export function TemplateShell({ pageKey, editMode, regionId, regionLabel, above, below, tenantId, children }: { pageKey: PageKey; editMode: boolean; /** when given, the slots render the owner-added blocks of this tenant (SlotBlocks) */ tenantId?: string; regionId: string; regionLabel: string; above?: ReactNode; below?: ReactNode; children: ReactNode }) {
  return (
    <>
      {editMode && <EditModeBridgeLoader pageKey={pageKey} buildId={process.env.NEXT_PUBLIC_BUILD_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"} />}
      <BlockSlot slot="above-content" editMode={editMode}>{above}{tenantId && <SlotBlocks pageKey={pageKey} slot="above-content" tenantId={tenantId} editMode={editMode} />}</BlockSlot>
      <LockedRegion regionId={regionId} label={regionLabel} editMode={editMode}>{children}</LockedRegion>
      <BlockSlot slot="below-content" editMode={editMode}>{below}{tenantId && <SlotBlocks pageKey={pageKey} slot="below-content" tenantId={tenantId} editMode={editMode} />}</BlockSlot>
    </>
  );
}
