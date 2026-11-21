"use client";

import { useEffect, useRef } from "react";
import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import { cn } from "@/lib/utils";

// Marketing motion primitives built on framer-motion (spring physics, scroll-linked values, variants).
// Every primitive degrades to static content under prefers-reduced-motion (useReducedMotion), the app-wide
// <MotionConfig reducedMotion="user"> also strips transform animations. No window scroll listeners: scroll-linked
// effects use useScroll/useTransform; pointer effects use motion values (no React state per frame).

const EASE_OUT = [0.16, 1, 0.3, 1] as const;
const finePointer = () => typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

// ---- Reveal system (CSS-first, once only, no-JS safe) --------------------------------------------------------------
// Server HTML is fully visible. After hydration, ONLY elements that are still below the fold are marked
// data-reveal="pending" (opacity 0 + 14px rise, see globals.css .mk-reveal) and flipped to "in" by one shared
// IntersectionObserver the first time they enter the viewport. Nothing is hidden before JS runs, elements already on
// screen never flash, and nothing replays (unobserve after first intersection). Reduced motion: never marked.
let revealIo: IntersectionObserver | null = null;
function watchReveal(el: HTMLElement): (() => void) | void {
  if (el.dataset.reveal === "in") return;
  if (typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = el.getBoundingClientRect();
  // Already on screen (or scrolled past, e.g. restored scroll / hash jump): leave visible, no animation, no flash.
  if (el.dataset.reveal !== "pending" && (r.top < window.innerHeight * 0.92 || r.bottom <= 0)) return;
  revealIo ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        (e.target as HTMLElement).dataset.reveal = "in";
        revealIo?.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.01 },
  );
  el.dataset.reveal = "pending";
  revealIo.observe(el);
  return () => revealIo?.unobserve(el);
}
function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) return watchReveal(el) ?? undefined;
  }, []);
  return ref;
}

const TAGS = { div: "div", li: "li", article: "article", section: "section", span: "span" } as const;

/** Fade + 14px rise once when scrolled into view. `delay` 0-6 staggers siblings (60ms steps). `from` is accepted for
 *  backward compatibility but every Reveal now uses the single fade-up pattern. */
export function Reveal({
  children,
  className,
  delay = 0,
  as = "div",
}: {
  children: React.ReactNode;
  className?: string;
  delay?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  from?: "left" | "right" | "scale";
  as?: keyof typeof TAGS;
}) {
  const ref = useReveal<HTMLElement>();
  const Comp = TAGS[as] as "div";
  return (
    <Comp ref={ref as React.RefObject<HTMLDivElement>} className={cn("mk-reveal", className)} data-delay={delay || undefined}>
      {children}
    </Comp>
  );
}

/** Parent that staggers its <StaggerItem> children in (60ms steps) when scrolled into view. */
export function Stagger({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className={cn("mk-stagger", className)}>
      {children}
    </div>
  );
}
export function StaggerItem({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mk-stagger-item", className)}>{children}</div>;
}

/** Headline word-by-word rise (masked). Pure CSS animation: runs at first paint, no JS, no pre-hydration blank. */
export function SplitWords({
  text,
  className,
  accent,
  accentClassName,
  delay = 0.1,
}: {
  text: string;
  className?: string;
  accent?: string;
  accentClassName?: string;
  delay?: number;
}) {
  const words = text.split(" ");
  const flags = new Array(words.length).fill(false);
  if (accent) {
    const m = new RegExp(accent, "i").exec(text);
    if (m) {
      const startIdx = m.index === 0 ? 0 : text.slice(0, m.index).trim().split(" ").length;
      const count = m[0].split(" ").length;
      for (let i = startIdx; i < Math.min(words.length, startIdx + count); i++) flags[i] = true;
    }
  }
  return (
    <span className={className} aria-hidden="true">
      {words.map((w, i) => (
        <span key={i} aria-hidden="true" className="inline-block overflow-hidden pb-[0.28em] align-bottom -mb-[0.28em]">
          <span className={cn("mk-word inline-block pb-[0.16em] pr-[0.22em]", flags[i] && accentClassName)} style={{ animationDelay: `${Math.round((delay + i * 0.06) * 1000)}ms` }}>
            {w}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Scroll-linked vertical parallax: content drifts `speed` px against the scroll. */
export function Parallax({ children, className, speed = 50 }: { children: React.ReactNode; className?: string; speed?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], [speed, -speed]);
  return (
    <motion.div ref={ref} className={className} style={reduce ? undefined : { y }}>
      {children}
    </motion.div>
  );
}

/** Thin page-scroll progress bar (spring-smoothed). */
export function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  // No spring: a spring keeps a rAF loop running for every scroll; the raw progress value is a single transform write.
  const scaleX = scrollYProgress;
  return <motion.div aria-hidden="true" className="fixed inset-x-0 top-0 z-[60] h-[3px] origin-left bg-gradient-to-r from-secondary to-brand-action print:hidden" style={{ scaleX }} />;
}

/** Counts up to `to` when scrolled into view. Server-rendered text is the final value (no layout shift, no-JS safe). */
export function CountUp({ to, prefix = "", suffix = "", duration = 1.6, decimals = 0, className }: { to: number; prefix?: string; suffix?: string; duration?: number; decimals?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  const fmt = (n: number) => prefix + n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
  useEffect(() => {
    if (!inView || reduce || !ref.current) return;
    const el = ref.current;
    const controls = animate(0, to, { duration, ease: EASE_OUT, onUpdate: (v) => { el.textContent = fmt(v); } });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduce, to, duration]);
  return (
    <span ref={ref} className={cn("inline-block tabular-nums", className)} style={{ minWidth: `${fmt(to).length}ch` }}>
      {fmt(to)}
    </span>
  );
}

/** Tilts its content toward the pointer with spring easing (desktop fine pointers). Listens on the parent. */
export function Tilt({ children, className, max = 5 }: { children: React.ReactNode; className?: string; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 140, damping: 18 });
  const sry = useSpring(ry, { stiffness: 140, damping: 18 });
  useEffect(() => {
    const el = ref.current;
    if (!el || reduce || !finePointer()) return;
    const host = el.parentElement ?? el;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      ry.set(((e.clientX - r.left) / r.width - 0.5) * max * 2);
      rx.set(-((e.clientY - r.top) / r.height - 0.5) * max * 2);
    };
    const leave = () => { rx.set(0); ry.set(0); };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => { host.removeEventListener("pointermove", move); host.removeEventListener("pointerleave", leave); };
  }, [max, reduce, rx, ry]);
  return (
    <motion.div ref={ref} className={className} style={{ rotateX: srx, rotateY: sry, transformPerspective: 1400 }}>
      {children}
    </motion.div>
  );
}

/** Container whose `.mk-card` descendants get a cursor-follow glow (CSS variables, no re-render). */
export function SpotlightGroup({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || reduce || !finePointer()) return;
    let raf = 0;
    let last: PointerEvent | null = null;
    const paint = () => {
      raf = 0;
      if (!last) return;
      const { clientX, clientY } = last;
      el.querySelectorAll<HTMLElement>(".mk-card").forEach((c) => {
        const r = c.getBoundingClientRect();
        c.style.setProperty("--mx", `${clientX - r.left}px`);
        c.style.setProperty("--my", `${clientY - r.top}px`);
      });
    };
    const move = (e: PointerEvent) => { last = e; if (!raf) raf = requestAnimationFrame(paint); };
    el.addEventListener("pointermove", move);
    return () => { el.removeEventListener("pointermove", move); if (raf) cancelAnimationFrame(raf); };
  }, [reduce]);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/** Magnetic spring pull toward the cursor + tap squish. Wrap any CTA. */
export function Magnetic({ children, className, strength = 0.3 }: { children: React.ReactNode; className?: string; strength?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const x = useSpring(useMotionValue(0), { stiffness: 220, damping: 16, mass: 0.6 });
  const y = useSpring(useMotionValue(0), { stiffness: 220, damping: 16, mass: 0.6 });
  useEffect(() => {
    const el = ref.current;
    if (!el || reduce || !finePointer()) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      x.set((e.clientX - (r.left + r.width / 2)) * strength);
      y.set((e.clientY - (r.top + r.height / 2)) * strength);
    };
    const leave = () => { x.set(0); y.set(0); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
  }, [strength, reduce, x, y]);
  return (
    <motion.span ref={ref} className={cn("inline-block", className)} style={{ x, y }} whileTap={reduce ? undefined : { scale: 0.95 }}>
      {children}
    </motion.span>
  );
}

/** Infinite marquee of short items (duplicated once for a seamless loop; the copy is aria-hidden). */
export function Marquee({ items, className }: { items: string[]; className?: string }) {
  const row = (hidden: boolean) => (
    <ul className={cn("flex shrink-0 items-center", hidden && "mk-marquee-dup")} aria-hidden={hidden || undefined}>
      {items.map((t) => (
        <li key={t} className="flex items-center whitespace-nowrap px-6 font-display text-2xl font-medium tracking-tight text-foreground/70 sm:text-3xl">
          {t}
          <span className="ml-12 size-1.5 rounded-full bg-secondary" aria-hidden="true" />
        </li>
      ))}
    </ul>
  );
  return (
    <div className={cn("mk-marquee-wrap overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]", className)}>
      <div className="mk-marquee">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
