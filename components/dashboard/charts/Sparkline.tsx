import { cn } from "@/lib/utils";

/**
 * Dependency-free SVG sparkline (server-renderable). Fixed viewBox + fixed pixel height = zero CLS.
 * Described, not decorative: role="img" with a text alternative. Zero is included in the range for
 * non-negative data so a flat-zero series reads as flat, not as a dramatic swing.
 */
export function Sparkline({ values, label, className, colorIndex = 1 }: { values: number[]; label: string; className?: string; colorIndex?: number }) {
  const W = 120;
  const H = 32;
  const clean = values.map((v) => (Number.isFinite(v) ? v : 0));
  if (clean.length < 2) return null;
  let max = clean[0];
  let min = clean[0];
  for (const v of clean) {
    if (v > max) max = v;
    if (v < min) min = v;
  }
  if (min > 0) min = 0;
  const span = max - min || 1;
  const step = W / (clean.length - 1);
  const pts = clean.map((v, i) => [Number((i * step).toFixed(1)), Number((H - 3 - ((v - min) / span) * (H - 6)).toFixed(1))] as const);
  const line = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={cn("h-8 w-full overflow-visible", COLOR[(colorIndex - 1) % 8], className)}>
      <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="currentColor" fillOpacity={0.12} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r={2.25} fill="currentColor" stroke="var(--card)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const COLOR = ["text-[var(--dv-1)]", "text-[var(--dv-2)]", "text-[var(--dv-3)]", "text-[var(--dv-4)]", "text-[var(--dv-5)]", "text-[var(--dv-6)]", "text-[var(--dv-7)]", "text-[var(--dv-8)]"] as const;
