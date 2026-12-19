// Module 17.4 / 17.16 section 11: TYPED link references for tenant-authored links (block buttons).
// The stored value is a short string (so it fits the existing text-field column and zod/parseSectionInput paths):
//   "page:<pageKey>"        -> resolved at render from PAGE_PATHS (a renamed path or slug never breaks the link)
//   "product:<id>"          -> /products/<id>          (entity id, never the slug text)
//   "category:<id>"         -> /products?category=<id>
//   "/path" or "https://…"  -> the legacy "web address" kinds (exactly isSafeLink semantics, unchanged)
//   "tel:+923001234567"     -> phone call            (digits, optional leading +, 7 to 15 digits)
//   "wa:923001234567"       -> https://wa.me/<digits> (WhatsApp; country code required, no leading 0 / +)
//   "mailto:name@host.tld"  -> email
// Validation runs at SAVE (parseSectionInput) AND at READ time on the storefront (readButton), so existing rows and restored revisions are re-checked.
// Pure and client-safe; never evaluates or inserts HTML. Resolved hrefs are always one of: internal path, https URL, tel:, mailto:.
import { isSafeLink } from "./links";
import { PAGE_PATHS } from "./page-paths";

export const LINK_KINDS = ["page", "product", "category", "web", "phone", "whatsapp", "email"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PHONE_RE = /^\+?[0-9]{7,15}$/;
const WA_RE = /^[1-9][0-9]{6,14}$/;
// Deliberately conservative: one @, a dotted host, printable ASCII, no quotes, spaces, commas or query chars.
const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+$/;
export const LINK_VALUE_MAX = 200;

export type ParsedLink = { kind: LinkKind; /** the safe href to render */ href: string; /** the page key / entity id / number / address */ ref: string };

/** Parse and validate a stored link value. null = invalid (callers must NOT render it). */
export function parseLinkValue(raw: unknown): ParsedLink | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || v.length > LINK_VALUE_MAX) return null;
  const m = /^(page|product|category|tel|wa|mailto):(.*)$/.exec(v);
  if (!m) return isSafeLink(v) ? { kind: "web", href: v, ref: v } : null;
  const [, scheme, rest] = m;
  switch (scheme) {
    case "page": {
      const p = (PAGE_PATHS as Record<string, string>)[rest];
      return Object.prototype.hasOwnProperty.call(PAGE_PATHS, rest) && p ? { kind: "page", href: p, ref: rest } : null;
    }
    case "product":
      return ID_RE.test(rest) ? { kind: "product", href: `/products/${rest}`, ref: rest } : null;
    case "category":
      return ID_RE.test(rest) ? { kind: "category", href: `/products?category=${rest}`, ref: rest } : null;
    case "tel":
      return PHONE_RE.test(rest) ? { kind: "phone", href: `tel:${rest}`, ref: rest } : null;
    case "wa":
      return WA_RE.test(rest) ? { kind: "whatsapp", href: `https://wa.me/${rest}`, ref: rest } : null;
    case "mailto":
      return EMAIL_RE.test(rest) ? { kind: "email", href: `mailto:${rest}`, ref: rest } : null;
    default:
      return null;
  }
}

export const isValidLinkValue = (v: unknown): v is string => parseLinkValue(v) !== null;
/** The href to render, or null when the stored value is not valid (read-time check). */
export const resolveLinkValue = (v: unknown): string | null => parseLinkValue(v)?.href ?? null;
/** Contact actions open the phone / mail app: no new tab, no rel needed. */
export const isContactHref = (href: string): boolean => href.startsWith("tel:") || href.startsWith("mailto:");

/** Normalise what an owner typed in the picker into a stored value (null = not valid for that kind). Phone / WhatsApp accept spaces, dashes, brackets. */
export function buildLinkValue(kind: LinkKind, input: string): string | null {
  const s = input.trim();
  let out: string;
  switch (kind) {
    case "page":
      out = `page:${s}`;
      break;
    case "product":
      out = `product:${s}`;
      break;
    case "category":
      out = `category:${s}`;
      break;
    case "web":
      out = s;
      break;
    case "phone":
      out = `tel:${s.replace(/[\s\-()]/g, "")}`;
      break;
    case "whatsapp":
      out = `wa:${s.replace(/[\s\-()+]/g, "")}`;
      break;
    case "email":
      out = `mailto:${s}`;
      break;
  }
  return parseLinkValue(out) ? out : null;
}
