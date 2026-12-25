import type { PageKey } from "@/lib/cms/shared";
import { getSlotBlocks } from "@/lib/storefront/page-copy";
import { BlockRenderer } from "@/components/storefront/blocks/BlockRenderer";

// 17.10 10.3 + 17.12: the owner-added blocks of ONE slot, rendered by the generic BlockRenderer. SERVER component. Renders nothing at all (no DOM) when the slot is empty,
// so a page with no non-core blocks has unchanged visitor HTML.
export async function SlotBlocks({ pageKey, slot, tenantId, editMode }: { pageKey: PageKey; slot: string; tenantId: string; editMode: boolean }) {
  const blocks = (await getSlotBlocks(pageKey))[slot] ?? [];
  if (blocks.length === 0) return null;
  return <BlockRenderer blocks={blocks} pageKey={pageKey} tenantId={tenantId} editMode={editMode} />;
}
