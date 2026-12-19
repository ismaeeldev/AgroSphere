import sharp from "sharp";

// Module 17.5: facts about an upload that Cloudinary does not give us in one place. Never throws (null = unknown): a failed analysis must not fail the upload.
export interface ImageFacts { width: number | null; height: number | null; avgColor: string | null }

const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

/** Average colour as "#rrggbb" (the whole image squeezed to one pixel), plus the pixel size from the file header. */
export async function analyzeImage(buffer: Buffer): Promise<ImageFacts> {
  try {
    const img = sharp(buffer, { failOn: "none", limitInputPixels: 100_000_000 });
    const meta = await img.metadata();
    const { data } = await img.clone().resize(1, 1, { fit: "cover" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return { width: meta.width ?? null, height: meta.height ?? null, avgColor: data.length >= 3 ? `#${hex(data[0])}${hex(data[1])}${hex(data[2])}` : null };
  } catch {
    return { width: null, height: null, avgColor: null };
  }
}
