"use client";

import { MotionConfig } from "framer-motion";

// Closes an app-wide gap flagged repeatedly during Module 4's UI polish pass: every Framer Motion
// `whileInView` entrance animation in this project (CapabilitySection, SecurityPillarCard, etc.)
// ignored `prefers-reduced-motion` because nothing wrapped the tree in `MotionConfig`. CSS-driven
// animations (tw-animate-css's `animate-in` utilities, plain CSS transitions) were already
// correctly covered by the global CSS guard in globals.css — this only closes the gap for Framer
// Motion specifically, which that CSS guard cannot reach since it's JS-driven, not CSS-animation-
// or CSS-transition-based.
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
