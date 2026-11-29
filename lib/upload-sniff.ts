import { sniffType } from "@/lib/product-import/media";

// Security review (docs/SECURITY-REVIEW.md, M-1): the multipart `file.type` is attacker-controlled. Dashboard image/label uploads
// must also prove, by MAGIC BYTES, that the bytes really are the declared type before they reach Cloudinary (so an SVG / HTML /
// script payload cannot be stored under a "image/png" label). SVG is never an accepted type.
export function uploadBytesMatchDeclared(bytes: Uint8Array, declaredType: string): boolean {
  const sniffed = sniffType(bytes);
  return sniffed !== null && sniffed === declaredType.toLowerCase();
}
