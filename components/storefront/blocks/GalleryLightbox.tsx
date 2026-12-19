"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";

// 17.12 Gallery: the ONLY client island of the block. Native <dialog> + showModal() gives a real focus trap, inert background and Esc-to-close; focus returns to the opener.
// Arrow keys move between images; no animation (reduced-motion safe). Images are lazy with a fixed aspect-ratio box (no layout shift).
export type GalleryImage = { src: string; alt: string };

export function GalleryLightbox({ images, colsClass }: { images: GalleryImage[]; colsClass: string }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const show = (i: number, el: HTMLElement) => {
    opener.current = el;
    setOpen(i);
  };
  const close = useCallback(() => dlg.current?.close(), []);
  useEffect(() => {
    const d = dlg.current;
    if (open !== null && d && !d.open) d.showModal();
  }, [open]);
  const step = useCallback((n: number) => setOpen((i) => (i === null ? i : (i + n + images.length) % images.length)), [images.length, setOpen]);
  const cur = open !== null ? images[open] : null;
  return (
    <>
      <ul className={`grid gap-3 ${colsClass}`}>
        {images.map((im, i) => (
          <li key={i}>
            <button type="button" onClick={(e) => show(i, e.currentTarget)} className="relative block aspect-square w-full overflow-hidden rounded-2xl bg-muted focus-visible:outline-2 focus-visible:outline-offset-2" aria-label={im.alt ? `Enlarge image: ${im.alt}` : `Enlarge image ${i + 1} of ${images.length}`} aria-haspopup="dialog">
              <Image src={im.src} alt={im.alt} fill sizes="(min-width:1024px) 25vw, (min-width:640px) 33vw, 50vw" className="object-cover" loading="lazy" unoptimized={!im.src.startsWith("/")} />
            </button>
          </li>
        ))}
      </ul>
      <dialog
        ref={dlg}
        aria-label="Image viewer"
        className="m-auto max-h-[92vh] max-w-[92vw] rounded-2xl bg-background p-3 backdrop:bg-black/80"
        onClose={() => {
          setOpen(null);
          opener.current?.focus();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          else if (e.key === "ArrowLeft") step(-1);
        }}
        onClick={(e) => {
          if (e.target === dlg.current) close();
        }}
      >
        {cur && (
          <div className="flex flex-col gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- tenant Cloudinary URL, validated server-side; viewer needs natural size */}
            <img src={cur.src} alt={cur.alt} className="max-h-[75vh] max-w-full rounded-xl object-contain" />
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => step(-1)} className="rounded-full border px-4 py-2 text-sm font-semibold" aria-label="Previous image">Previous</button>
              <span className="text-sm text-muted-foreground" aria-live="polite">{(open ?? 0) + 1} / {images.length}</span>
              <button type="button" onClick={() => step(1)} className="rounded-full border px-4 py-2 text-sm font-semibold" aria-label="Next image">Next</button>
              <button type="button" onClick={close} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" autoFocus>Close</button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
