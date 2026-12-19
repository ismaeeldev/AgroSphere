// 17.12: the row shape the generic renderer consumes and safe readers for the stored JSON body. Pure.
import { resolveLinkValue } from "@/lib/cms/link-refs";
import { isTenantImageUrl } from "@/lib/case-studies/shared";

export type BlockRow = {
  sectionKey: string;
  blockType: string | null;
  headline: string | null;
  subheadline: string | null;
  body: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  variant: string | null;
  style: unknown;
  deviceVisibility: unknown;
  isVisible?: boolean;
};

/** body JSON -> { key: string } (strings only, each clipped); anything malformed -> {}. */
export function readBodyFields(body: string | null, maxLen = 1200): Record<string, string> {
  if (!body) return {};
  try {
    const o: unknown = JSON.parse(body);
    if (typeof o !== "object" || o === null || Array.isArray(o)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(o)) if (typeof v === "string" && k.length <= 40) out[k] = v.slice(0, maxLen);
    return out;
  } catch {
    return {};
  }
}

/** A button needs a label AND a valid link, else it is not rendered. */
export function readButton(label: string | undefined, href: string | undefined): { label: string; href: string } | null {
  const l = (label ?? "").trim();
  const h = (href ?? "").trim();
  const resolved = l ? resolveLinkValue(h) : null; // read-time validation + typed-reference resolution (17.4)
  return resolved ? { label: l, href: resolved } : null;
}

/** Image shown only when it is a bundled /path or THIS tenant's upload. */
export function readImage(url: string | null, tenantId?: string): string | null {
  if (!url) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return tenantId && isTenantImageUrl(url, tenantId) ? url : null;
}

export const pickVariant = (variant: string | null, allowed: readonly string[], fallback: string): string => (variant && allowed.includes(variant) ? variant : fallback);
