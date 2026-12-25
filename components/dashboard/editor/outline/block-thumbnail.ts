// Module 17.6: STATIC section thumbnails. A library card never mounts a real section component (17.6 audit: no 20+ mounted sections, CI budget 12):
// each block type is drawn from a tiny declarative wireframe (rectangles in a 100 x 60 box) rendered as inline SVG with neutral tokens only.
export interface ThumbShape { x: number; y: number; w: number; h: number; r?: number; tone: "strong" | "soft" | "accent" }

const T = (x: number, y: number, w: number, h = 3, tone: ThumbShape["tone"] = "soft"): ThumbShape => ({ x, y, w, h, r: 1.5, tone });
const IMG = (x: number, y: number, w: number, h: number): ThumbShape => ({ x, y, w, h, r: 3, tone: "soft" });
const BTN = (x: number, y: number, w = 18): ThumbShape => ({ x, y, w, h: 6, r: 3, tone: "accent" });

const BY_TYPE: Record<string, ThumbShape[]> = {
  "rich-text": [T(10, 10, 50, 5, "strong"), T(10, 22, 80), T(10, 29, 78), T(10, 36, 82), T(10, 43, 60)],
  "image-text": [IMG(8, 10, 38, 40), T(54, 12, 36, 5, "strong"), T(54, 24, 38), T(54, 31, 34), BTN(54, 42)],
  banner: [T(25, 14, 50, 6, "strong"), T(30, 26, 40), BTN(41, 38)],
};
const BY_CATEGORY: Record<string, ThumbShape[]> = {
  hero: [T(10, 12, 44, 6, "strong"), T(10, 24, 40), BTN(10, 38), IMG(60, 8, 32, 44)],
  content: [T(10, 10, 50, 5, "strong"), T(10, 22, 80), T(10, 29, 70), T(10, 36, 76)],
  "social-proof": [IMG(8, 12, 26, 36), IMG(37, 12, 26, 36), IMG(66, 12, 26, 36)],
  conversion: [T(25, 14, 50, 6, "strong"), T(18, 28, 64, 8), BTN(41, 42)],
  catalog: [IMG(8, 8, 26, 22), IMG(37, 8, 26, 22), IMG(66, 8, 26, 22), T(8, 36, 20), T(37, 36, 20), T(66, 36, 20)],
};

export function thumbnailShapes(type: string, category: string): ThumbShape[] {
  return BY_TYPE[type] ?? BY_CATEGORY[category] ?? BY_CATEGORY.content;
}
