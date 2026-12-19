import type { ReactNode } from "react";

// 17.12 / 17.6: STATIC section-library thumbnails (pure SVG, no storefront component is ever mounted, no data, no images). Keyed by block type.
const bar = (y: number, w: number, o = 0.5) => <rect x="8" y={y} width={w} height="4" rx="2" fill="currentColor" opacity={o} />;
export const BLOCK_THUMBNAILS: Record<string, () => ReactNode> = {
  "rich-text": () => (
    <svg viewBox="0 0 120 72" role="img" aria-hidden="true" className="h-full w-full">
      {bar(10, 60, 0.8)}{bar(24, 104)}{bar(32, 98)}{bar(40, 104)}{bar(52, 40)}{bar(60, 70)}
    </svg>
  ),
  "image-text": () => (
    <svg viewBox="0 0 120 72" role="img" aria-hidden="true" className="h-full w-full">
      <rect x="8" y="8" width="50" height="56" rx="4" fill="currentColor" opacity="0.25" />
      <circle cx="26" cy="26" r="6" fill="currentColor" opacity="0.4" />
      <path d="M8 56l16-14 12 10 8-6 14 12v6H12z" fill="currentColor" opacity="0.35" />
      <rect x="66" y="12" width="44" height="6" rx="3" fill="currentColor" opacity="0.8" />
      <rect x="66" y="26" width="46" height="4" rx="2" fill="currentColor" opacity="0.5" />
      <rect x="66" y="34" width="40" height="4" rx="2" fill="currentColor" opacity="0.5" />
      <rect x="66" y="48" width="24" height="9" rx="4.5" fill="currentColor" opacity="0.8" />
    </svg>
  ),
  banner: () => (
    <svg viewBox="0 0 120 72" role="img" aria-hidden="true" className="h-full w-full">
      <rect x="4" y="14" width="112" height="44" rx="6" fill="currentColor" opacity="0.2" />
      <rect x="30" y="24" width="60" height="6" rx="3" fill="currentColor" opacity="0.8" />
      <rect x="40" y="35" width="40" height="4" rx="2" fill="currentColor" opacity="0.5" />
      <rect x="44" y="45" width="32" height="8" rx="4" fill="currentColor" opacity="0.8" />
    </svg>
  ),
};

// 17.12 second batch thumbnails (same static-SVG contract; the first batch's map is above).
const frame = (children: ReactNode) => (
  <svg viewBox="0 0 120 72" role="img" aria-hidden="true" className="h-full w-full">{children}</svg>
);
const box = (x: number, y: number, w: number, h: number, o = 0.3) => <rect x={x} y={y} width={w} height={h} rx="4" fill="currentColor" opacity={o} />;
Object.assign(BLOCK_THUMBNAILS, {
  gallery: () => frame(<>{box(8, 10, 32, 24)}{box(44, 10, 32, 24, 0.4)}{box(80, 10, 32, 24)}{box(8, 38, 32, 24, 0.4)}{box(44, 38, 32, 24)}{box(80, 38, 32, 24, 0.4)}</>),
  faq: () => frame(<>{box(8, 8, 104, 14, 0.2)}{bar(13, 70, 0.8)}{box(8, 26, 104, 14, 0.2)}{bar(31, 56, 0.8)}{box(8, 44, 104, 14, 0.2)}{bar(49, 64, 0.8)}</>),
  "feature-cards": () => frame(<>{box(8, 12, 32, 48, 0.2)}{box(44, 12, 32, 48, 0.2)}{box(80, 12, 32, 48, 0.2)}<circle cx="24" cy="26" r="5" fill="currentColor" opacity="0.7" /><circle cx="60" cy="26" r="5" fill="currentColor" opacity="0.7" /><circle cx="96" cy="26" r="5" fill="currentColor" opacity="0.7" /></>),
  quotes: () => frame(<>{box(8, 10, 50, 52, 0.2)}{box(62, 10, 50, 52, 0.2)}<text x="14" y="30" fontSize="20" fill="currentColor" opacity="0.7">“</text>{bar(36, 38, 0.5)}{bar(46, 26, 0.8)}</>),
  video: () => frame(<>{box(10, 8, 100, 56, 0.25)}<path d="M54 28l16 8-16 8z" fill="currentColor" opacity="0.8" /></>),
  "product-highlights": () => frame(<>{box(8, 10, 22, 34, 0.3)}{box(34, 10, 22, 34, 0.3)}{box(60, 10, 22, 34, 0.3)}{box(86, 10, 22, 34, 0.3)}{bar(50, 20, 0.7)}{bar(58, 14, 0.4)}</>),
  "contact-info": () => frame(<><circle cx="22" cy="22" r="6" fill="currentColor" opacity="0.6" />{bar(19, 60, 0.7)}<circle cx="22" cy="40" r="6" fill="currentColor" opacity="0.6" />{bar(37, 50, 0.7)}<circle cx="22" cy="58" r="4" fill="currentColor" opacity="0.6" />{bar(56, 70, 0.5)}</>),
  divider: () => frame(<><rect x="8" y="35" width="104" height="2" rx="1" fill="currentColor" opacity="0.5" /></>),
});
