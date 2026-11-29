import { cn } from "@/lib/utils";
import { AgroSphereIcon } from "@/components/brand/AgroSphereLogo";

// The store's placeholder logo (used when a tenant has not uploaded one): the AgroSphere leaf icon.
// `tone` is kept for existing callers; the icon carries its own colours on both tones.
export function BrandMark({ className }: { className?: string; tone?: "solid" | "glass" }) {
  return <AgroSphereIcon size={40} className={cn("rounded-[0.85rem] shadow-md transition-transform duration-500 group-hover:rotate-[-6deg] group-hover:scale-105", className)} />;
}
