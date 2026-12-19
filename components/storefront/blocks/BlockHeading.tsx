import { createElement } from "react";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";

/** Section heading for blocks: level from the page outline (never a hard-coded h1). */
export function BlockHeading({ text, level, edit, center }: { text: string | null | undefined; level: 2 | 3; edit?: SectionEdit; center?: boolean }) {
  const t = text?.trim();
  if (!t) return null;
  return createElement(`h${level}`, { className: `mb-8 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl${center ? " text-center" : ""}`, ...attrsFor(edit, "headline") }, t);
}
