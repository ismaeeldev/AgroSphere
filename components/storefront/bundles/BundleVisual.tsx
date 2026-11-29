import { Leaf } from "lucide-react";
import type { StorefrontBundle } from "@/lib/bundles/server";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// A bundle is several products, so its picture is the products themselves: up to three of their photos, overlapped like a stack of cards on a soft brand
// wash. On hover (the parent carries `group`) the side photos fan out and the centre one rises. rotate / translate are their own CSS properties, so they
// are named in the transition list.
type Thumb = StorefrontBundle["constituents"][number];

function Photo({ c, className }: { c: Thumb; className: string }) {
  return (
    <span className={`absolute overflow-hidden rounded-2xl bg-card shadow-[0_14px_30px_-12px_rgb(15_23_42/0.45)] ring-[3px] ring-card transition-[translate,rotate,scale] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${className}`}>
      {c.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- tenant images are remote
        <img src={deliveryImageUrl(c.image, 320) ?? c.image} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <span className="flex size-full items-center justify-center bg-gradient-to-br from-primary-mid to-primary">
          <Leaf className="size-8 text-white/50" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}

export function BundleVisual({ bundle, className = "" }: { bundle: StorefrontBundle; className?: string }) {
  const pics = bundle.constituents.slice(0, 3);
  const [first, second, third] = pics;
  return (
    <div className={`relative isolate overflow-hidden bg-gradient-to-br from-primary/12 via-secondary/10 to-accent/15 ${className}`} aria-hidden="true">
      <span className="absolute -right-10 -top-10 size-44 rounded-full bg-secondary/15 blur-2xl" />
      <span className="absolute -bottom-12 -left-8 size-40 rounded-full bg-primary/15 blur-2xl" />
      {pics.length === 1 && first && <Photo c={first} className="left-1/2 top-1/2 size-[46%] -translate-x-1/2 -translate-y-1/2 group-hover:scale-105" />}
      {pics.length === 2 && first && second && (
        <>
          <Photo c={first} className="left-[24%] top-1/2 size-[42%] -translate-y-1/2 -rotate-6 group-hover:-translate-x-2 group-hover:-rotate-[10deg]" />
          <Photo c={second} className="right-[24%] top-1/2 size-[42%] -translate-y-[44%] rotate-6 group-hover:translate-x-2 group-hover:rotate-[10deg]" />
        </>
      )}
      {pics.length >= 3 && first && second && third && (
        <>
          <Photo c={first} className="left-[10%] top-1/2 size-[38%] -translate-y-[44%] -rotate-[9deg] group-hover:-translate-x-2 group-hover:-rotate-[14deg]" />
          <Photo c={third} className="right-[10%] top-1/2 size-[38%] -translate-y-[44%] rotate-[9deg] group-hover:translate-x-2 group-hover:rotate-[14deg]" />
          <Photo c={second} className="left-1/2 top-1/2 z-10 size-[44%] -translate-x-1/2 -translate-y-[54%] group-hover:-translate-y-[60%]" />
        </>
      )}
    </div>
  );
}
