import Image from "next/image";
import { cn } from "@/lib/utils";
import { Reveal } from "@/components/marketing/motion";

// Shared building blocks for the premium marketing site. Every product image on the marketing site is a REAL capture of the running
// AgroSphere demo tenant (public/images/marketing/real/*), never an illustration or a placeholder.

export function Eyebrow({ children, className, tone = "light" }: { children: React.ReactNode; className?: string; tone?: "light" | "dark" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-semibold uppercase tracking-[0.14em]",
        tone === "dark" ? "border-white/20 bg-white/10 text-primary-foreground" : "border-primary/15 bg-primary/[0.06] text-primary-ink",
        className
      )}
    >
      <span className="relative flex size-1.5" aria-hidden="true"><span className="mk-ping absolute inline-flex size-full rounded-full bg-secondary" /><span className="relative size-1.5 rounded-full bg-secondary" /></span>
      {children}
    </span>
  );
}

/** Section heading: small eyebrow, serif display title, muted intro. `align` centres it for stand-alone sections. */
export function SectionHeading({
  eyebrow,
  title,
  intro,
  align = "center",
  className,
  tone = "light",
}: {
  eyebrow?: string;
  title: React.ReactNode;
  intro?: React.ReactNode;
  align?: "center" | "left";
  className?: string;
  tone?: "light" | "dark";
}) {
  return (
    <Reveal className={cn("flex max-w-3xl flex-col gap-4", align === "center" ? "mx-auto items-center text-center" : "items-start text-left", className)}>
      {eyebrow && <Eyebrow tone={tone}>{eyebrow}</Eyebrow>}
      <h2 className={cn("font-display text-[2.25rem] font-semibold leading-[1.05] tracking-[-0.025em] text-balance sm:text-5xl lg:text-[3.6rem]", tone === "dark" ? "text-primary-foreground" : "text-foreground")}>{title}</h2>
      {intro && <p className={cn("max-w-2xl text-base leading-relaxed sm:text-lg", tone === "dark" ? "text-primary-foreground/75" : "text-muted-foreground")}>{intro}</p>}
    </Reveal>
  );
}

/**
 * A real product capture in a quiet window frame. `url` (optional) is the address bar text - pass the REAL demo URL, not a made-up
 * customer domain. Images are 16:10 captures (1440x900 viewport), so the frame keeps that ratio and never crops the UI.
 */
export function ShotFrame({
  src,
  alt,
  url,
  priority = false,
  sizes = "(min-width: 1024px) 720px, 100vw",
  className,
  imgClassName,
  ratio = "16/10",
}: {
  src: string;
  alt: string;
  url?: string;
  priority?: boolean;
  sizes?: string;
  className?: string;
  imgClassName?: string;
  ratio?: "16/10" | "4/3" | "1/1";
}) {
  return (
    <figure
      className={cn(
        "group/shot relative overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10 shadow-[0_60px_120px_-50px_rgba(10,50,22,0.6),0_20px_44px_-24px_rgba(10,50,22,0.3)] transition-transform duration-700 ease-out hover:-translate-y-1",
        className
      )}
    >
      {url && (
        <div className="flex items-center gap-3 border-b border-border/70 bg-muted/50 px-4 py-2.5">
          <div className="flex gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-[#ff5f57]/80" />
            <span className="size-2.5 rounded-full bg-[#febc2e]/80" />
            <span className="size-2.5 rounded-full bg-[#28c840]/80" />
          </div>
          <div className="mx-auto max-w-sm flex-1 truncate rounded-md bg-background/90 px-3 py-1 text-center font-mono text-[11px] text-muted-foreground ring-1 ring-border/60">
            {url}
          </div>
          <div className="w-10" aria-hidden="true" />
        </div>
      )}
      <div className={cn("relative w-full", ratio === "16/10" ? "aspect-[16/10]" : ratio === "4/3" ? "aspect-[4/3]" : "aspect-square")}>
        <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className={cn("object-cover object-top transition-transform duration-[1400ms] ease-out group-hover/shot:scale-[1.03] max-sm:origin-top-left max-sm:scale-[1.4]", imgClassName)} />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/25 via-transparent to-transparent opacity-60" />
      </div>
    </figure>
  );
}

/** Phone-shaped capture (390x844 viewport). */
export function PhoneShot({ src, alt, className, priority = false }: { src: string; alt: string; className?: string; priority?: boolean }) {
  return (
    <figure
      className={cn(
        "relative overflow-hidden rounded-[2rem] bg-card p-1.5 ring-1 ring-foreground/15 shadow-[0_30px_60px_-25px_rgba(16,64,32,0.5)]",
        className
      )}
    >
      <div className="relative aspect-[390/844] w-full overflow-hidden rounded-[1.6rem]">
        <Image src={src} alt={alt} fill sizes="240px" priority={priority} className="object-cover object-top" />
      </div>
    </figure>
  );
}
