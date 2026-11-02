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
    return <img src={image} alt="" className={cn("h-10 w-10 shrink-0 rounded-full object-cover", className)} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground", className)}
    >
      {initials || "?"}
    </span>
  );
}
