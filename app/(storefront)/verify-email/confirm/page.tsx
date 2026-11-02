import type { Metadata } from "next";
import { VerifyEmailConfirmClient } from "@/components/storefront/auth/VerifyEmailConfirmClient";

// Module 7.5 (SRS 4.1) — the verification-link landing page. Route naming mirrors Module 3.4's
// password-reset confirm (`/api/auth/reset-password/confirm`): page `/verify-email/confirm?token=`,
// API `POST /api/customer/verify-email/confirm`. The token is consumed by a client-side POST after
// render — never as a GET side effect — so a mail scanner prefetching the link can't burn it.
export const metadata: Metadata = { title: "Verify your email", robots: { index: false, follow: false } };

export default async function VerifyEmailConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  return <VerifyEmailConfirmClient token={typeof token === "string" ? token : ""} />;
}
