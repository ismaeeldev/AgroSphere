"use client";

import { useState } from "react";

// 17.12 Video: click-to-load. Nothing is requested from the video host until the visitor presses play. `src` is built SERVER-SIDE from a validated id
// (lib/cms/blocks/field-validators.ts videoEmbedUrl): only youtube-nocookie.com / player.vimeo.com can ever reach the iframe.
export function VideoPlayer({ src, title }: { src: string; title: string }) {
  const [on, setOn] = useState(false);
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-3xl bg-foreground/90">
      {on ? (
        <iframe src={src} title={title} loading="lazy" className="absolute inset-0 size-full" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" />
      ) : (
        <button type="button" onClick={() => setOn(true)} className="absolute inset-0 flex size-full items-center justify-center text-white focus-visible:outline-2 focus-visible:outline-offset-[-4px]" aria-label={`Play video: ${title}`}>
          <span className="flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="ml-1 size-7 fill-current"><path d="M8 5v14l11-7z" /></svg>
          </span>
        </button>
      )}
    </div>
  );
}
