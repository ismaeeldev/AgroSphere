// Fill these in ONLY with real, permissioned data. <SocialProof /> renders nothing while all three lists are empty
// (in development it shows a dashed placeholder so the slot is not forgotten). Inputs needed are listed in docs/MY-TODO.md.
export interface CustomerLogo { name: string; src: string; href?: string }
export interface CustomerQuote { quote: string; name: string; role: string; company: string }
export interface RealMetric { value: string; label: string; source: string }

export const CUSTOMER_LOGOS: CustomerLogo[] = [];
export const CUSTOMER_QUOTES: CustomerQuote[] = [];
export const REAL_METRICS: RealMetric[] = [];
