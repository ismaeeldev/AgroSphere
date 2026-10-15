"use client";

import { usePathname } from "next/navigation";
import { StorefrontNavbar } from "@/components/storefront/layout/StorefrontNavbar";
import { StorefrontFooter } from "@/components/storefront/layout/StorefrontFooter";

export function ClientLayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isFullPage = pathname === "/login" || pathname === "/signup" || pathname === "/chatbot";

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground scroll-smooth">
      {!isFullPage && <StorefrontNavbar />}
      <main className="flex-1">
        {children}
      </main>
      {!isFullPage && <StorefrontFooter />}
    </div>
  );
}
