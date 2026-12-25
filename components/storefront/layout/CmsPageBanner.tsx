import type { ReactNode } from "react";
import { PageBanner } from "@/components/storefront/layout/PageBanner";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import type { SectionCopy } from "@/lib/storefront/page-copy";

// 17.10: PageBanner fed by the tenant's published `page-header` copy (built-in text when none), with edit-mode attributes and the 17.7/17.8 block style.
// Visitor HTML with no CMS row is byte-identical to a plain <PageBanner> with the same defaults.
export function CmsPageBanner({ copy, edit, tenantId, defaultTitle, defaultIntro, eyebrow, image, className }: { copy?: SectionCopy; edit?: SectionEdit; tenantId?: string; defaultTitle: ReactNode; defaultIntro?: ReactNode; eyebrow?: string; image?: string; className?: string }) {
  return (
    <EditableBlock edit={edit} style={copy?.style} deviceVisibility={copy?.deviceVisibility} tenantId={tenantId}>
      <PageBanner image={image} className={className} eyebrow={eyebrow} title={copy?.headline ?? defaultTitle} intro={copy?.subheadline ?? defaultIntro} bodyText={copy?.body} titleAttrs={attrsFor(edit, "headline")} introAttrs={attrsFor(edit, "subheadline")} />
    </EditableBlock>
  );
}
