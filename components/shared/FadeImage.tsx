"use client";

import { useState } from "react";
import Image, { type ImageProps } from "next/image";
import { cn } from "@/lib/utils";

// Thin next/image wrapper that fades the image in once it has actually decoded, instead of the
// raw pop-in you get from next/image alone on a slow connection (no blurDataURL is generated for
// these marketing stills, so this is the cheapest fix: opacity 0 -> 1 on the native onLoad event).
// Uses a plain CSS `transition`, so the global prefers-reduced-motion guard in globals.css (which
// clamps every transition-duration to 0.01ms) already neutralizes this for users who ask for it —
// no separate JS check needed here, same reasoning Hero/TrustSection already use for animate-in.
export function FadeImage({ className, onLoad, alt, ...props }: ImageProps) {
  const [loaded, setLoaded] = useState(false);

  return (
    <Image
      {...props}
      alt={alt}
      className={cn(
        "transition-opacity duration-500 motion-reduce:transition-none",
        loaded ? "opacity-100" : "opacity-0",
        className
      )}
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
    />
  );
}
