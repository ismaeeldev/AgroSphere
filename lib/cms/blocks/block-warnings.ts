// 17.12: contrast warnings for the new blocks (editor/publish side). Wraps computeStyleWarnings; the banner's DEFAULT background is a theme token we cannot resolve here,
// so an explicit hex text colour on a banner with no background of its own yields an "unknown" advisory instead of a guess.
import { computeStyleWarnings, parseStyle, type StyleWarning } from "../style-schema";

export function computeBlockWarnings(blockType: string, style: unknown, ctx: { avgColor?: string | null; pageBackground?: string } = {}): StyleWarning[] {
  const p = parseStyle(style);
  if (!p.ok) return [];
  if (blockType === "banner" && (!p.value.background || p.value.background.type === "none") && typeof p.value.text?.color === "string" && p.value.text.color !== "auto" && p.value.text.color.startsWith("#")) {
    return [{ code: "contrast_unknown", severity: "warning", message: "The banner's default background follows your brand colour, so this text colour could not be checked. Pick a background colour or use Auto." }];
  }
  return computeStyleWarnings(style, ctx);
}
