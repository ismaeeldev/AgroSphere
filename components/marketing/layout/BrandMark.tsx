import Link from "next/link";
import { cn } from "@/lib/utils";

// Logo lockup shared by navbar and footer: leaf tile + wordmark. Fixed sizes (never animated) so the header cannot shift layout.
export function BrandMark({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  const tile = size === "lg" ? "size-11 rounded-2xl" : "size-9 rounded-xl";
  const icon = size === "lg" ? "size-6" : "size-5";
  const word = size === "lg" ? "text-2xl" : "text-[1.3rem]";
  return (
    <Link
      href="/"
      aria-label="AgroSphere home"
      className={cn("group inline-flex min-h-11 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", className)}
    >
      <span className={cn("flex items-center justify-center bg-gradient-to-br from-brand-action to-primary shadow-sm shadow-primary/25 ring-1 ring-inset ring-white/20 transition-transform duration-200 group-hover:-rotate-3 motion-reduce:transition-none motion-reduce:group-hover:rotate-0", tile)}>
        <svg className={cn("text-white", icon)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
          <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
        </svg>
      </span>
      <span className={cn("font-display font-semibold leading-none tracking-[-0.03em] text-foreground", word)}>
        Agro<span className="text-primary-ink">Sphere</span>
      </span>
    </Link>
  );
}
