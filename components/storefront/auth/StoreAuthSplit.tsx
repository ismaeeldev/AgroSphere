"use client";

import { useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Calculator, PackageCheck, RotateCcw, ShieldCheck } from "lucide-react";
import { AgroSphereIcon } from "@/components/brand/AgroSphereLogo";
import { splitWordmark } from "@/lib/storefront/wordmark";
import { cn } from "@/lib/utils";
import { LoopingVideo } from "./LoopingVideo";

// Storefront sign-in / sign-up frame. Sign-in keeps the form on the LEFT, sign-up on the RIGHT. Moving between the two plays one smooth slide: the form
// and the video panel glide past each other and land on their new sides (desktop only; no motion for reduced-motion visitors or on a first load).

const SLIDE_MS = 700;
// Which side the previous sign-in / sign-up screen put its form on. Module memory: it survives client-side navigation and resets on a full reload.
let lastSide: "left" | "right" | null = null;

// The video panel exists only at lg and up, and never plays for reduced-motion visitors. Mounting the <video> only then means a phone never downloads
// the clip (a display:none <video preload="auto"> still downloads it). Server render: false, so the poster frame is what paints first.
const VIDEO_QUERIES = ["(min-width: 1024px)", "(prefers-reduced-motion: reduce)"] as const;
function subscribeVideo(cb: () => void) {
  const lists = VIDEO_QUERIES.map((q) => window.matchMedia(q));
  lists.forEach((l) => l.addEventListener("change", cb));
  return () => lists.forEach((l) => l.removeEventListener("change", cb));
}
function videoWanted() {
  return window.matchMedia(VIDEO_QUERIES[0]).matches && !window.matchMedia(VIDEO_QUERIES[1]).matches;
}

const FEATURES = [
  { icon: PackageCheck, title: "Order tracking", sub: "Every order, in one place" },
  { icon: RotateCcw, title: "One-tap reorder", sub: "Repeat a past order fast" },
  { icon: Calculator, title: "Dose calculator", sub: "Right rate for your crop" },
  { icon: ShieldCheck, title: "Secure checkout", sub: "Card payments via Stripe" },
] as const;

function Lockup({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const [head, tail] = splitWordmark(name);
  return (
    <div className="flex items-center gap-3">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- tenant logo (Cloudinary), same source as the navbar
        <img src={logoUrl} alt={name} className="h-11 w-auto max-w-[200px] object-contain" />
      ) : (
        <>
          <AgroSphereIcon size={44} />
          <span className="flex flex-col items-start leading-none">
            <span className="text-xl font-extrabold tracking-tight text-foreground">{tail ? head.trim() : name}</span>
            {tail && <span className="mt-1 text-[11px] font-bold uppercase tracking-[0.26em] text-primary-ink">{tail}</span>}
          </span>
        </>
      )}
    </div>
  );
}

type Phase = "idle" | "from" | "to";

export function StoreAuthSplit({
  side,
  brandName,
  logoUrl,
  heading,
  lead,
  poster,
  children,
}: {
  /** Which side the form sits on at lg and up. */
  side: "left" | "right";
  brandName: string;
  logoUrl: string | null;
  heading: string;
  lead: string;
  poster: string;
  children: ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const showVideo = useSyncExternalStore(subscribeVideo, videoWanted, () => false);

  // Runs before paint on a client-side navigation, so the incoming page starts where the previous page's panels were, then glides to its own.
  useLayoutEffect(() => {
    const prev = lastSide;
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!prev || prev === side || !wide || calm) {
      lastSide = side;
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the slide has to start from the previous side before the first paint
    setPhase("from");
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setPhase("to")));
    const done = window.setTimeout(() => {
      lastSide = side; // only recorded once the slide has finished, so React's dev double-run of this effect still animates
      setPhase("idle");
    }, SLIDE_MS + 120);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(done);
    };
  }, [side]);

  // Where each column starts (percent of its own width). The form came from the opposite side of where it lands; the panel is the mirror image.
  const formFrom = side === "right" ? "-100%" : "100%";
  const panelFrom = side === "right" ? "100%" : "-100%";
  const slide = (from: string): React.CSSProperties =>
    phase === "idle" ? {} : { transform: phase === "from" ? `translateX(${from})` : "translateX(0)", transition: phase === "to" ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)` : "none" };

  return (
    <div className={cn("auth-scope auth-dash relative grid min-h-[100dvh] overflow-x-clip bg-background lg:h-[100dvh] lg:overflow-hidden", /* video panel ~45% (42% from xl) instead of half the screen; the columns are in DOM order, so the template mirrors with the form side */ side === "left" ? "lg:grid-cols-[1.2fr_1fr] xl:grid-cols-[1.4fr_1fr]" : "lg:grid-cols-[1fr_1.2fr] xl:grid-cols-[1fr_1.4fr]")} data-auth="storefront">
      <div
        className={cn("relative z-10 flex min-w-0 flex-col bg-background px-6 pb-10 pt-6 sm:px-10 lg:h-[100dvh] lg:overflow-y-auto lg:px-14 lg:py-6 xl:px-24", side === "left" ? "lg:order-1" : "lg:order-2")}
        style={slide(formFrom)}
      >
        <div className="relative -mx-6 -mt-6 mb-8 h-36 overflow-hidden sm:-mx-10 sm:h-44 lg:hidden" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element -- frame taken from the same video (public/brand/auth) */}
          <img src={poster} alt="" width={1280} height={720} decoding="async" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-background/60 via-transparent to-transparent" />
        </div>
        <div className="flex w-full max-w-[26rem] items-center justify-between gap-4 lg:mx-auto 2xl:max-w-[28rem]">
          <Lockup name={brandName} logoUrl={logoUrl} />
          <Link href="/" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to store
          </Link>
        </div>
        <div className="flex flex-1 items-center py-10 lg:py-3">
          <div className="auth-split__inner !my-0 w-full max-w-[26rem] !p-0 lg:!mx-auto 2xl:max-w-[28rem]">{children}</div>
        </div>
        <p className="w-full max-w-[26rem] text-xs text-muted-foreground lg:mx-auto 2xl:max-w-[28rem]">Secured by AgroSphere</p>
      </div>

      <aside
        className={cn("relative hidden overflow-hidden bg-primary lg:block", side === "left" ? "lg:order-2" : "lg:order-1")}
        style={slide(panelFrom)}
        aria-hidden="true"
      >
        <div className="sticky top-0 h-[100dvh] overflow-hidden">
          {/* Curved inner edge: two page-coloured corner pieces drawn OVER the video. (Rounding the panel itself fails: a playing video is not clipped
              by rounded corners / clip-path and leaves black wedges.) */}
          <span aria-hidden="true" className={cn("pointer-events-none absolute top-0 z-30 size-10", side === "left" ? "left-0" : "right-0")} style={{ background: `radial-gradient(circle at ${side === "left" ? "100% 100%" : "0% 100%"}, transparent 39px, var(--background) 40px)` }} />
          <span aria-hidden="true" className={cn("pointer-events-none absolute bottom-0 z-30 size-10", side === "left" ? "left-0" : "right-0")} style={{ background: `radial-gradient(circle at ${side === "left" ? "100% 0%" : "0% 0%"}, transparent 39px, var(--background) 40px)` }} />
          {/* Poster frame: shows while the video loads, and is the whole picture when motion is reduced. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- frame taken from the same video (public/brand/auth) */}
          <img src={poster} alt="" width={1280} height={720} decoding="async" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" />
          {showVideo && <LoopingVideo src="/images/auth_video.mp4" poster={poster} className="absolute inset-0" />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/10" />
          <div className="absolute inset-0 bg-gradient-to-br from-primary/35 via-transparent to-transparent mix-blend-multiply" />
          <div className="absolute inset-x-0 bottom-0 p-10 text-white xl:p-14">
            <p className="max-w-lg text-balance text-4xl font-semibold leading-[1.08] tracking-tight xl:text-5xl">{heading}</p>
            <p className="mt-4 max-w-md text-lg leading-relaxed text-white/85">{lead}</p>
            <ul className="mt-9 grid max-w-xl grid-cols-2 gap-3">
              {FEATURES.map(({ icon: Icon, title, sub }) => (
                <li key={title} className="flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-md">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                    <Icon className="size-[18px]" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold leading-tight">{title}</span>
                    <span className="mt-0.5 block text-xs leading-snug text-white/70">{sub}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}
