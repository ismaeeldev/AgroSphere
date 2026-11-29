// Category image rule, same as product images (lib/product-validation.ts httpsUrl, which is not exported
// and that file is out of scope): https-only, valid URL; categories additionally cap at 500 chars.
export const CATEGORY_IMAGE_MAX = 500;

import { isTenantImageUrl } from "@/lib/case-studies/shared";

/** Audit C-002: when `tenantId` is given the URL must also be an asset THIS tenant uploaded (our upload routes always produce one). */
export function categoryImageError(value: string, tenantId?: string): string | null {
  if (value.length > CATEGORY_IMAGE_MAX) return `Image URL must be ${CATEGORY_IMAGE_MAX} characters or fewer.`;
  try {
    if (new URL(value).protocol !== "https:") return "Image URL must be a valid https link.";
  } catch {
    return "Image URL must be a valid https link.";
  }
  if (tenantId && !isTenantImageUrl(value, tenantId)) return "Image must be uploaded through the category form.";
  return null;
}
