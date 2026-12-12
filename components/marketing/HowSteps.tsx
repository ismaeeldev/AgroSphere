"use client";

import { useEffect, useRef } from "react";
import { Check, Lock, ShieldCheck } from "lucide-react";

// Scroll-linked "How it works": a JS-measured progress value (--hw-p, set through the CSSOM, never an inline style attribute, so the page CSP is respected)
// fills the rail and lights the steps one after another; each step's mini illustration plays when its step activates. Reversible on scroll back.
// Progressive: server HTML shows every step fully visible. The dimmed/animated state only exists once this effect has run (data-enhanced), and
// never when the visitor prefers reduced motion.
export interface Step { n: string; title: string; body: string }

const THRESHOLDS = [0.1, 0.42, 0.74];

function StepArt({ i, domain }: { i: number; domain: string }) {
  const line = "h-1.5 rounded-full bg-white/25";
  return (
    <div aria-hidden="true" className="h-24 rounded-xl bg-black/15 p-3 ring-1 ring-white/10">
      {i === 0 && (
        <div className="grid gap-2">
          <div className="flex items-center gap-2"><span className="w-12 text-[11px] text-white/60">Company</span><span className="hw-type hw-d1 h-5 flex-1 rounded bg-white/15 px-2 text-[11px] leading-5 text-white/90">Highland Agro</span></div>
          <div className="flex items-center gap-2"><span className="w-12 text-[11px] text-white/60">Address</span><span className="hw-type hw-d2 h-5 flex-1 truncate rounded bg-white/15 px-2 text-[11px] leading-5 text-white/90">highland.{domain}</span></div>
          <div className="flex items-center gap-2"><span className="w-12 text-[11px] text-white/60">Plan</span><span className="hw-type hw-d3 h-5 flex-1 rounded bg-secondary/40 px-2 text-[11px] leading-5 text-white">Standard</span></div>
        </div>
      )}
      {i === 1 && (
        <div className="grid gap-2">
          {["Business details", "Store address", "Crop-protection focus"].map((x, k) => (
            <div key={x} className="flex items-center gap-2 text-[11px] text-white/85">
              <span className={`hw-check hw-d${k + 1} flex size-4 items-center justify-center rounded-full bg-secondary/60 text-white`}><Check className="size-2.5" strokeWidth={3.5} /></span>{x}
            </div>
          ))}
        </div>
      )}
      {i === 2 && (
        <div className="grid gap-2">
          <div className="hw-slide hw-d1 flex items-center gap-2 rounded bg-white/10 px-2 py-1 text-[11px] text-white/90"><Lock className="size-3" />https://highland.{domain}</div>
          <div className="hw-slide hw-d2 flex items-center gap-2 text-[11px] text-white/85"><ShieldCheck className="size-3.5 text-secondary" />Stripe connected</div>
          <div className="flex gap-1.5"><span className={`hw-grow hw-d3 ${line} w-1/3`} /><span className={`hw-grow hw-d3 ${line} w-1/4`} /></div>
        </div>
      )}
    </div>
  );
}

export function HowSteps({ steps, domain }: { steps: Step[]; domain: string }) {
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const el = root.current, ol = list.current;
    if (!el || !ol) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; // everything stays visible and static
    const parts = [...el.querySelectorAll<HTMLElement>("[data-hw-step]")];
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = ol.getBoundingClientRect(), vh = window.innerHeight;
      // 0 when the steps start entering (85% down the viewport), 1 when their bottom reaches ~55% of the viewport.
      const p = Math.min(1, Math.max(0, (0.85 * vh - r.top) / (0.3 * vh + r.height)));
      el.style.setProperty("--hw-p", p.toFixed(4));
      for (const part of parts) part.dataset.active = String(p >= (THRESHOLDS[Number(part.dataset.hwStep)] ?? 1));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    el.dataset.enhanced = "true";
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => { window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); if (raf) cancelAnimationFrame(raf); };
  }, []);

  return (
    <div ref={root} className="hw relative mx-auto mt-14 max-w-5xl pl-8 md:pl-0">
      {/* Rail: vertical along the cards on phones, horizontal above them from md up. Both fill from --hw-p. */}
      <div aria-hidden="true" className="hw-rail absolute bottom-6 left-2 top-2 w-px overflow-hidden rounded-full bg-white/15 md:hidden"><div className="hw-fill hw-fill-y h-full w-full bg-gradient-to-b from-secondary to-white/70" /></div>
      <div aria-hidden="true" className="relative hidden md:block">
        <div className="hw-rail h-1 overflow-hidden rounded-full bg-white/10"><div className="hw-fill hw-fill-x h-full rounded-full bg-gradient-to-r from-secondary to-white/80" /></div>
        <div className="absolute inset-x-0 -top-[7px] grid grid-cols-3">
          {steps.map((s, i) => (
            <span key={s.n} className="flex justify-center"><span data-hw-step={i} data-active="true" className="hw-dot size-[18px] rounded-full bg-[#0b3a1d] ring-2 ring-white/25" /></span>
          ))}
        </div>
      </div>
      <ol ref={list} className="mt-6 grid gap-6 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.n} data-hw-step={i} data-active="true" className="hw-card flex flex-col gap-3 rounded-3xl bg-white/[0.07] p-7 ring-1 ring-white/15 sm:p-8">
            <span className="hw-num font-display text-5xl font-semibold leading-none text-secondary">{s.n}</span>
            <h3 className="font-display text-2xl font-semibold tracking-[-0.005em] text-primary-foreground">{s.title}</h3>
            <p className="text-sm leading-relaxed text-primary-foreground/80">{s.body}</p>
            <div className="mt-2"><StepArt i={i} domain={domain} /></div>
          </li>
        ))}
      </ol>
    </div>
  );
}
