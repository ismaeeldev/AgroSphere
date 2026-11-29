import Link from "next/link";
import { cn } from "@/lib/utils";
import { AgroSphereLogo } from "@/components/brand/AgroSphereLogo";

// Logo lockup shared by navbar and footer: the AgroSphere wordmark. Fixed height (never animated) so the header cannot shift layout.
export function BrandMark({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  return (
    <Link
      href="/"
      aria-label="AgroSphere home"
      className={cn("group inline-flex min-h-11 items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", className)}
    >
      <AgroSphereLogo height={size === "lg" ? 48 : 38} />
    </Link>
  );
}
