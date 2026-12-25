import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { LINK_REL_EXTERNAL } from "@/lib/cms/links";
import { parseVideoUrl, videoEmbedUrl, videoWatchUrl } from "@/lib/cms/blocks/field-validators";
import { pickVariant, readBodyFields, type BlockRow } from "./block-data";
import { BlockHeading } from "./BlockHeading";
import { VideoPlayer } from "./VideoPlayer";

// 17.12 Video: the stored URL is only parsed for provider + id (strict regex); the embed URL and the fallback watch link are rebuilt by the server. An invalid URL renders nothing.
export const VIDEO_VARIANTS = ["default", "narrow"] as const;

export function VideoBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, VIDEO_VARIANTS, "default");
  const f = readBodyFields(row.body, 200);
  const ref = parseVideoUrl(f.url);
  if (!ref) return null;
  const title = (f.videoTitle ?? "").trim().slice(0, 100) || row.headline?.trim() || "Video";
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container className={variant === "narrow" ? "max-w-3xl" : undefined}>
          <BlockHeading text={row.headline} level={headingLevel} edit={edit} />
          <VideoPlayer src={videoEmbedUrl(ref)} title={title} />
          <p className="mt-3 text-sm text-muted-foreground">
            <a href={videoWatchUrl(ref)} target="_blank" rel={LINK_REL_EXTERNAL} className="underline underline-offset-4">Watch on {ref.provider === "youtube" ? "YouTube" : "Vimeo"}</a>
          </p>
        </Container>
      </section>
    </EditableBlock>
  );
}
