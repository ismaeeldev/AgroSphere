import {
  DIAGNOSIS_ALLOWED_IMAGE_TYPES,
  DIAGNOSIS_MAX_IMAGE_BYTES,
  DIAGNOSIS_MAX_IMAGES,
  DIAGNOSIS_MESSAGES,
} from "./config";

type AllowedType = (typeof DIAGNOSIS_ALLOWED_IMAGE_TYPES)[number];

export type ImageValidation =
  | { ok: true; mimeType: AllowedType }
  | { ok: false; status: number; error: "no_image" | "too_many_images" | "invalid_type" | "file_too_large"; message: string };

/** Sniffs the real format from magic bytes; the declared Content-Type alone is never trusted. */
export function sniffImageType(buf: Uint8Array): AllowedType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  )
    return "image/webp";
  return null;
}

export interface UploadedFileLike {
  type: string;
  size: number;
}

/** Count / declared type / size checks (cheap, before reading bytes). Returns null when the files pass. */
export function validateFileMeta(files: UploadedFileLike[]): Extract<ImageValidation, { ok: false }> | null {
  if (files.length === 0) return { ok: false, status: 400, error: "no_image", message: DIAGNOSIS_MESSAGES.noImage };
  if (files.length > DIAGNOSIS_MAX_IMAGES) return { ok: false, status: 400, error: "too_many_images", message: DIAGNOSIS_MESSAGES.tooManyImages };
  const f = files[0];
  if (!(DIAGNOSIS_ALLOWED_IMAGE_TYPES as readonly string[]).includes(f.type))
    return { ok: false, status: 400, error: "invalid_type", message: DIAGNOSIS_MESSAGES.badType };
  if (f.size === 0) return { ok: false, status: 400, error: "no_image", message: DIAGNOSIS_MESSAGES.noImage };
  if (f.size > DIAGNOSIS_MAX_IMAGE_BYTES) return { ok: false, status: 413, error: "file_too_large", message: DIAGNOSIS_MESSAGES.tooLarge };
  return null;
}

/** Bytes-level check after reading: the real format must be allowed and agree with the declared type. */
export function validateImageBytes(declaredType: string, buf: Uint8Array): ImageValidation {
  const sniffed = sniffImageType(buf);
  if (!sniffed || sniffed !== declaredType) return { ok: false, status: 400, error: "invalid_type", message: DIAGNOSIS_MESSAGES.badType };
  if (buf.length > DIAGNOSIS_MAX_IMAGE_BYTES) return { ok: false, status: 413, error: "file_too_large", message: DIAGNOSIS_MESSAGES.tooLarge };
  return { ok: true, mimeType: sniffed };
}
