/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

// Storefront officer photo with an initials fallback (officer photos are Cloudinary URLs; no remotePatterns
// are configured, so a plain img like the dashboard avatar).
export function OfficerAvatar({ name, image, className }: { name: string; image: string | null; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
  if (image) {
    return <img src={image} alt={name} className={cn("shrink-0 rounded-full border-2 border-background object-cover shadow-sm", className)} />;
  }
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-full bg-primary/10 font-black text-foreground", className)}>
      {initials || "?"}
    </span>
  );
}
