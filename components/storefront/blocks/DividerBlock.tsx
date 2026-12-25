import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { pickVariant, type BlockRow } from "./block-data";

// 17.12 Divider / spacer: style only, no content. line + dots are decorative separators (role=separator for AT), space is aria-hidden empty height.
export const DIVIDER_VARIANTS = ["line", "dots", "space"] as const;

export function DividerBlock({ row, edit, tenantId }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, DIVIDER_VARIANTS, "line");
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <div className="py-4">
        <Container>
          {variant === "line" && <hr className="border-t border-border" />}
          {variant === "dots" && (
            <div role="separator" className="flex justify-center gap-3 text-muted-foreground/60" aria-hidden="true">
              <span className="size-1.5 rounded-full bg-current" /><span className="size-1.5 rounded-full bg-current" /><span className="size-1.5 rounded-full bg-current" />
            </div>
          )}
          {variant === "space" && <div aria-hidden="true" className="h-10 md:h-16" />}
        </Container>
      </div>
    </EditableBlock>
  );
}
