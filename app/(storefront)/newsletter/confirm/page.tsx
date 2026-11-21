import type { Metadata } from "next";
import { NewsletterTokenClient } from "@/components/storefront/newsletter/NewsletterTokenClient";

// SF3: double opt-in landing. The token is consumed by a client-side POST after render (never a GET side effect).
export const metadata: Metadata = { title: "Confirm subscription", robots: { index: false, follow: false } };

export default async function NewsletterConfirmPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return <NewsletterTokenClient mode="confirm" token={typeof token === "string" ? token : ""} />;
}
