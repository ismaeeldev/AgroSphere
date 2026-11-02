"use client";

import { useAnimation, useInView, useReducedMotion, type Variants } from "framer-motion";
import { useEffect, useRef } from "react";

const EASE = [0.16, 1, 0.3, 1] as const;

// Short rise used by storefront home sections. Content is forced visible if the
// observer never fires, so a section cannot stay at opacity 0.
export function useScrollReveal(delay = 0) {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  const isInView = useInView(ref, { once: true, margin: "0px 0px -8% 0px" });
  const controls = useAnimation();

  useEffect(() => {
    if (reduce || isInView) controls.start("visible");
  }, [isInView, controls, reduce]);

  useEffect(() => {
    if (reduce) return;
    const id = window.setTimeout(() => controls.start("visible"), 1400);
    return () => window.clearTimeout(id);
  }, [controls, reduce]);

  const variants: Variants = {
    hidden: reduce ? { opacity: 1, y: 0 } : { opacity: 0, y: 16 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: reduce ? 0 : 0.55, delay: reduce ? 0 : delay, ease: EASE },
    },
  };

  return { ref, controls, variants };
}
