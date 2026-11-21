"use client";

import { motion } from "framer-motion";
import { BrandMark } from "@/components/storefront/layout/BrandMark";
import { useStoreBrand } from "@/components/storefront/layout/BrandContext";
import { splitWordmark } from "@/lib/storefront/wordmark";
import { Leaf, Sprout, ShieldCheck, TrendingUp } from "lucide-react";

const floaters = [
  { icon: Leaf, top: "15%", left: "10%", size: 32, delay: 0, duration: 5 },
  { icon: Sprout, top: "65%", left: "8%", size: 24, delay: 1.5, duration: 6 },
  { icon: Leaf, top: "30%", left: "80%", size: 20, delay: 0.8, duration: 4.5 },
  { icon: ShieldCheck, top: "75%", left: "75%", size: 28, delay: 2, duration: 5.5 },
  { icon: TrendingUp, top: "50%", left: "50%", size: 18, delay: 1, duration: 7 },
];

interface AuthVisualProps {
  heading: string;
  subheading: string;
}

export function AuthVisual({ heading, subheading }: AuthVisualProps) {
  const brand = useStoreBrand();
  const chatLive = !!brand.chatLive;
  const [head, tail] = splitWordmark(brand.name);
  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-primary via-primary-mid to-primary-mid flex flex-col items-center justify-center p-12">

      {/* Background image */}
      {/* <Image
        src="/hero_bg.png"
        alt=""
        fill
        priority
        className="object-cover opacity-[0.18] blur-[0.5px] scale-105"
      /> */}

      {/* Video background with CSS fallback */}
      <div className="absolute inset-0 overflow-hidden bg-primary-glass">
        <video
          autoPlay
          muted
          loop
          playsInline
          preload="none"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-[0.30] scale-105"
        >
          <source src="/images/auth_video.mp4" type="video/mp4" />
        </video>
      </div>

      {/* Gradient overlays */}
      <div className="absolute inset-0 bg-gradient-to-br from-primary/80 via-primary/60 to-transparent" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_40%,rgba(76,175,80,0.2),transparent_60%)]" />

      {/* Floating leaf/icon particles */}
      {floaters.map(({ icon: Icon, top, left, size }, i) => (
        <div key={i} className="pointer-events-none absolute text-white/15" style={{ top, left }}>
          <Icon size={size} aria-hidden="true" />
        </div>
      ))}

      {/* Ambient glow blob */}
      <div className="absolute -bottom-20 -left-20 w-80 h-80 bg-secondary/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -top-20 -right-20 w-60 h-60 bg-accent/15 rounded-full blur-3xl pointer-events-none" />

      {/* Content */}
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.9, ease: "easeOut" }}
        className="relative z-10 text-center max-w-sm"
      >
        {/* Logo */}
        <div className="flex items-center justify-center gap-2 mb-10">
          {brand.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- tenant logos are remote
            <img src={brand.logoUrl} alt={brand.name} className="h-12 w-auto max-w-[220px] object-contain" />
          ) : (
            <>
              <BrandMark tone="glass" className="h-12 w-12" />
              <span className="text-left text-3xl font-extrabold leading-tight tracking-tight text-white">
                {head}
                {tail && <span className="text-white">{tail}</span>}
              </span>
            </>
          )}
        </div>

        <h2 className="mb-4 text-3xl font-extrabold leading-tight text-white md:text-4xl">
          {heading}
        </h2>
        <p className="text-white text-base leading-relaxed">{subheading}</p>

        {/* Stats row */}
        <div className="mt-10 grid grid-cols-2 gap-4">
          {[
            { val: "Lab-tested", label: "Certified formulas" },
            chatLive ? { val: "AI help", label: "Crop assistant" } : { val: "Dose tool", label: "Precision dosing" },
            { val: "Expert", label: "Agronomy support" },
            { val: "Secure", label: "Safe checkout" },
          ].map(({ val, label }) => (
            <div
              key={label}
              className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl px-4 py-3"
            >
              <p className="text-white font-extrabold text-xl">{val}</p>
              <p className="text-white text-xs mt-0.5">{label}</p>
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
