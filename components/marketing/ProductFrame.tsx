import Image from "next/image";
import { cn } from "@/lib/utils";

// Frames for the real product screenshots (public/images/marketing/real, captured from a demo store with sample data; see
// scripts/marketing/README.md). Server component, no motion. The box keeps the image's own aspect ratio so nothing shifts.

type Shot = { src: string; alt: string; sizes: string; priority?: boolean };

/** Browser-window frame (traffic lights, URL pill) around a 1500x938 desktop screenshot. */
export function ProductFrame({ src, alt, sizes, priority = false, url = "yourstore.agrosphere.shop", className }: Shot & { url?: string; className?: string }) {
  return (
    <figure className={cn("m-0 overflow-hidden rounded-2xl bg-card shadow-[0_1px_2px_rgb(0_0_0/0.06),0_12px_24px_-8px_rgb(0_0_0/0.14),0_40px_80px_-24px_rgb(0_0_0/0.28)] ring-1 ring-foreground/10", className)}>
      <div aria-hidden="true" className="flex items-center gap-3 border-b border-border/70 bg-muted/60 px-3.5 py-2.5">
        <span className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-[#ff5f56]" />
          <span className="size-2.5 rounded-full bg-[#ffbd2e]" />
          <span className="size-2.5 rounded-full bg-[#27c93f]" />
        </span>
        <span className="mx-auto max-w-[16rem] flex-1 truncate rounded-md border border-border/50 bg-background/80 px-3 py-0.5 text-center font-mono text-[11px] text-muted-foreground">{url}</span>
        <span className="w-10" />
      </div>
      <Image src={src} alt={alt} width={1500} height={938} sizes={sizes} priority={priority} loading={priority ? undefined : "lazy"} className="block h-auto w-full" />
    </figure>
  );
}

/** Phone frame around a 600x1298 mobile screenshot. */
export function PhoneFrame({ src, alt, sizes, priority = false, className }: Shot & { className?: string }) {
  return (
    <figure className={cn("m-0 overflow-hidden rounded-[2rem] border-[6px] border-foreground/85 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.06),0_16px_32px_-10px_rgb(0_0_0/0.2),0_40px_70px_-24px_rgb(0_0_0/0.3)]", className)}>
      <Image src={src} alt={alt} width={600} height={1298} sizes={sizes} priority={priority} loading={priority ? undefined : "lazy"} className="block h-auto w-full" />
    </figure>
  );
}
