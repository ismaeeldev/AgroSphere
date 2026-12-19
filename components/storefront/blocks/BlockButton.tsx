import Link from "next/link";
import { LINK_REL_EXTERNAL, isExternalLink } from "@/lib/cms/links";
import { isContactHref } from "@/lib/cms/link-refs";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";

/** Button for blocks. `href` MUST already have passed readButton/isSafeLink. `rounded-full` is the hook of the `data-blk-button` style rules (globals.css). */
export function BlockButton({ label, href, field, edit, secondary }: { label: string; href: string; field: string; edit?: SectionEdit; secondary?: boolean }) {
  const cls = secondary
    ? "inline-flex items-center justify-center rounded-full border-2 border-current px-6 py-3 text-sm font-semibold transition-opacity hover:opacity-80"
    : "inline-flex items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90";
  if (isContactHref(href)) {
    return (
      <a href={href} className={cls} {...attrsFor(edit, field)}>
        {label}
      </a>
    );
  }
  if (isExternalLink(href)) {
    return (
      <a href={href} target="_blank" rel={LINK_REL_EXTERNAL} className={cls} {...attrsFor(edit, field)}>
        {label}
      </a>
    );
  }
  return (
    <Link href={href} className={cls} {...attrsFor(edit, field)}>
      {label}
    </Link>
  );
}
