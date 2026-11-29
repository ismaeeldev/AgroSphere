import type { Metadata } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import "./globals.css";

// Self-hosted variable fonts (@fontsource-variable, bundled in node_modules) instead of next/font/google: no build/dev-time
// request to Google (it silently fell back to system fonts whenever the machine was offline or fonts.googleapis.com was blocked,
// so headings rendered in Arial), no third-party font hosts for the strict CSP, and identical typography in every environment.
const geistSans = localFont({
  variable: "--font-geist-sans",
  src: [{ path: "../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2", weight: "100 900", style: "normal" }],
  display: "swap",
  preload: false, // only a fallback in --font-sans (Inter is primary)
});
const geistMono = localFont({
  variable: "--font-geist-mono",
  src: [{ path: "../node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2", weight: "100 900", style: "normal" }],
  display: "swap",
  preload: false, // mono is only used for small chrome/code snippets below the fold on marketing
});
const inter = localFont({
  variable: "--font-inter",
  src: [{ path: "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", weight: "100 900", style: "normal" }],
  // SF-C: optional (not swap): a font that arrives after first paint re-wrapped the storefront hero h1 (deterministic CLS 0.018059 on every cold first load, with sources = hero column + quick actions). The preloaded face is used when it is ready within the short block period; otherwise this page view keeps the metric-adjusted fallback and never swaps.
  display: "optional",
});
const plusJakartaSans = localFont({
  variable: "--font-heading",
  src: [{ path: "../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2", weight: "200 800", style: "normal" }],
  display: "optional", // see --font-inter: no late swap, no layout shift
});
// Editorial display face for the marketing site (headlines). Fraunces: soft, warm serif with a variable weight axis.
const fraunces = localFont({
  variable: "--font-display",
  src: [
    { path: "../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2", weight: "100 900", style: "normal" },
    { path: "../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-italic.woff2", weight: "100 900", style: "italic" },
  ],
  // optional: never swaps after first paint (a late swap re-wrapped the 72px /pricing h1 and shifted the card grid by 73px, CLS 0.027).
  // adjustFontFallback matches the fallback serif metrics to Fraunces so the no-swap render is near-identical.
  display: "optional",
  adjustFontFallback: "Times New Roman",
});

export const metadata: Metadata = {
  title: "AgroSphere | Smart Crop Protection",
  description: "Premium pesticide and crop protection solutions for modern farmers.",
};

import { ToastProvider } from "@/context/ToastProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryProvider } from "@/components/shared/QueryProvider";
import { OfflineBanner } from "@/components/shared/OfflineBanner";
import { MotionProvider } from "@/components/shared/MotionProvider";
import { SentryClientInit } from "@/components/shared/SentryClientInit";
import { StagingBanner } from "@/components/shared/StagingBanner";

// Module 14.4: reading the per-request nonce makes every route dynamic, which Next requires to stamp the nonce on its own
// bootstrap scripts (statically prerendered HTML cannot carry a per-request nonce under a strict-dynamic policy).
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const h = await headers();
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${plusJakartaSans.variable} ${fraunces.variable}`}>
      <body className="antialiased">
        <MotionProvider>
          <QueryProvider>
            <TooltipProvider>
              <ToastProvider>
                {process.env.NEXT_PUBLIC_SENTRY_DSN ? <SentryClientInit tenantId={h.get("x-tenant-id")} /> : null}
                <OfflineBanner />
                {/* Module 15.1: staging-only banner (NEXT_PUBLIC_IS_STAGING === "true"), fixed-positioned, shared by all 4 interfaces */}
                <StagingBanner />
                {children}
              </ToastProvider>
            </TooltipProvider>
          </QueryProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
