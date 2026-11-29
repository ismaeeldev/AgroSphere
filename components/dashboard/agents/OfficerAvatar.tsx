/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

// Circular person's-photo treatment (h-10 w-10 rounded-full object-cover) — deliberately distinct
// from the rectangular h-10 w-16 product thumbnails. Falls back to initials when there is no photo.
export function OfficerAvatar({ name, image, className }: { name: string; image: string | null; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  if (image) {
    return <img src={image} alt="" className={cn("h-10 w-10 shrink-0 rounded-full border border-border/70 object-cover shadow-2xs ring-2 ring-background", className)} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted/60 font-mono text-xs font-semibold text-foreground/90 shadow-2xs ring-2 ring-background", className)}
    >
      {initials || "?"}
    </span>
  );
}
