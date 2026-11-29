import { DIAGNOSIS_MAX_IMAGE_BYTES } from "@/lib/diagnosis/config";

// F-2740: phone photos are often 6-12 MB. Shrink them in the browser (long edge 1600 px, JPEG 80%) BEFORE uploading, so a farmer on a weak
// connection sends a few hundred KB instead of waiting a minute for a rejection. Any failure returns the original file; the server still validates.
export const DIAGNOSIS_RESIZE_LONG_EDGE = 1600;
export const DIAGNOSIS_JPEG_QUALITY = 0.8;
/** Largest raw photo we try to shrink; beyond this the file is refused up front (decoding it could exhaust a phone's memory). */
export const DIAGNOSIS_MAX_RAW_BYTES = 40 * 1024 * 1024;
/** Files at or under this size are sent as they are (re-encoding would only lose detail). */
const SKIP_BELOW_BYTES = 1024 * 1024;

export function targetDimensions(width: number, height: number, longEdge = DIAGNOSIS_RESIZE_LONG_EDGE): { width: number; height: number } {
  const m = Math.max(width, height);
  if (!(m > longEdge)) return { width, height };
  const k = longEdge / m;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** True when the raw photo is too big to even attempt (pre-check, before decoding). */
export function rawPhotoTooLarge(size: number): boolean {
  return size > DIAGNOSIS_MAX_RAW_BYTES;
}

export async function prepareDiagnosisImage(file: File): Promise<File> {
  try {
    if (file.size <= SKIP_BELOW_BYTES || typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = targetDimensions(bmp.width, bmp.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, width, height);
    bmp.close?.();
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/jpeg", DIAGNOSIS_JPEG_QUALITY));
    if (!blob || blob.size === 0 || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export function stillTooLarge(file: { size: number }): boolean {
  return file.size > DIAGNOSIS_MAX_IMAGE_BYTES;
}
