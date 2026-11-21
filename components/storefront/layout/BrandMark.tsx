import { cn } from "@/lib/utils";

// The store's fallback logo mark (used when a tenant has not uploaded a logo): a rounded tile in the
// tenant's own --primary colours holding a leaf inside an orbit ring. Pure SVG, themeable, no assets.
// `.brand-leaf` sways on the parent `.group` hover (see globals.css).
export function BrandMark({ className, tone = "solid" }: { className?: string; tone?: "solid" | "glass" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[0.85rem] shadow-md transition-transform duration-500 group-hover:rotate-[-6deg] group-hover:scale-105",
        tone === "solid"
          ? "bg-gradient-to-br from-primary-mid via-primary to-primary-glass shadow-primary/30"
          : "bg-white/15 ring-1 ring-white/30 backdrop-blur",
        className
      )}
    >
      <span className="pointer-events-none absolute -right-2 -top-2 h-6 w-6 rounded-full bg-secondary/50 blur-md" />
      <svg viewBox="0 0 32 32" fill="none" className="relative h-[68%] w-[68%] text-white">
        <circle className="brand-orbit" cx="16" cy="16" r="12.5" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" strokeDasharray="3 3" />
        <g className="brand-leaf">
          <path d="M9.5 22.5C9.5 14 15 9 23 8.5c.4 8.2-4.6 13.8-12.6 14" fill="currentColor" fillOpacity="0.95" />
          <path d="M9.5 22.5c3.2-4.6 6.4-7.4 10.3-9.6" stroke="var(--primary)" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      </svg>
    </span>
  );
}
