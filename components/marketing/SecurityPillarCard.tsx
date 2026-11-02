"use client";

import { motion } from "framer-motion";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// Scroll-reveal fade-up on entry, same whileInView/viewport convention CapabilitySection.tsx
// (4.3) established. Framer Motion honors prefers-reduced-motion via the root-level
// <MotionConfig reducedMotion="user"> in components/shared/MotionProvider.tsx (app/layout.tsx).
//
// Hover-lift matches the card-grid register already established on Pricing's tier cards
// (hover:-translate-y-1 hover:shadow-lg) — unlike About's single full-width callout (which
// deliberately skips a lift transform since there's only one of it on the page), this IS a
// multi-card grid where a "pick me"-style hover affordance is the right register.
//
// `icon` is a rendered element (e.g. <Shield className="..." />), not a component reference —
// a Server Component (the page) cannot pass a component TYPE as a prop into a Client Component
// (confirmed via a real runtime error: "Functions cannot be passed directly to Client
// Components"), so the icon must be resolved to a JSX element server-side before crossing that
// boundary, the same reason CapabilitySection.tsx never passes a bare LucideIcon type either.
export function SecurityPillarCard({
  icon,
  fullWidth,
  children,
}: {
  icon: React.ReactNode;
  fullWidth?: boolean;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      viewport={{ once: true, margin: "-80px" }}
      className={cn(fullWidth && "md:col-span-2")}
    >
      <Card className="group h-full p-8 transition-all duration-200 hover:-translate-y-1 hover:shadow-lg">
        <div className="flex size-12 items-center justify-center rounded-full bg-secondary/10 transition-colors duration-200 group-hover:bg-secondary/20">
          {icon}
        </div>
        {children}
      </Card>
    </motion.div>
  );
}
