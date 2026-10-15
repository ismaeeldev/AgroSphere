import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "AgroSphere | Smart Crop Protection",
  description: "Premium pesticide and crop protection solutions for modern farmers.",
};

import { ToastProvider } from "@/context/ToastProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryProvider } from "@/components/shared/QueryProvider";
import { OfflineBanner } from "@/components/shared/OfflineBanner";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${inter.variable}`}>
      <body className="antialiased">
        <QueryProvider>
          <TooltipProvider>
            <ToastProvider>
              <OfflineBanner />
              {/* Module 15.1 renders a staging-only banner here, gated behind NEXT_PUBLIC_IS_STAGING — fixed-positioned, outside the normal layout flow */}
              {children}
            </ToastProvider>
          </TooltipProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
