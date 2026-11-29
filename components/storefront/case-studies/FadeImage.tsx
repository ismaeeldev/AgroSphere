"use client";

import { useEffect, useRef, useState } from "react";

// Remote case-study picture that fades in over a soft placeholder once decoded (no hard pop-in as the grid paints). A picture that was already
// cached before hydration is detected on mount, so it never stays hidden; a broken one just reveals the placeholder.
export function FadeImage({ src, className = "" }: { src: string; className?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ref.current?.complete) setReady(true);
  }, []);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tenant images are remote (Cloudinary); next.config has no remotePatterns
    <img
      ref={ref}
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onLoad={() => setReady(true)}
      onError={() => setReady(true)}
      className={`${className} transition-[opacity,scale,transform] motion-reduce:transition-none ${ready ? "opacity-100" : "opacity-0"}`}
    />
  );
}
