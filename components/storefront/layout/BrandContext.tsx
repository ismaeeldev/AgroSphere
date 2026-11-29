"use client";

import { createContext, useContext, type ReactNode } from "react";

type Brand = { name: string; logoUrl: string | null; chatLive?: boolean; legalBaseUrl?: string; isDemo?: boolean };
const BrandContext = createContext<Brand>({ name: "Store", logoUrl: null, chatLive: false });

// The storefront layout resolves the tenant once on the server; client-only pages (login, signup)
// read the store's own name/logo here instead of hardcoding the platform brand.
export function BrandProvider({ brand, children }: { brand: Brand; children: ReactNode }) {
  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}
export function useStoreBrand(): Brand {
  return useContext(BrandContext);
}
