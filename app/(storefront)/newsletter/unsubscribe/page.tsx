import type { Metadata } from "next";
import { NewsletterTokenClient } from "@/components/storefront/newsletter/NewsletterTokenClient";

// SF3: unsubscribe landing. A deliberate button press posts the token, so a mail scanner opening the link changes nothing.
export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };

export default async function NewsletterUnsubscribePage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return <NewsletterTokenClient mode="unsubscribe" token={typeof token === "string" ? token : ""} />;
}
