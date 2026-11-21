// SRS 4.11 names the verification-resend route literally as `/verify-email/resend` (customer, rate-limited).
// The implementation lives at /api/customer/verify-email/resend (Module 7.5, next to the other customer APIs);
// this is a thin alias so the SRS-literal path is reachable and gated identically (same CSRF wrapper, same
// per-account + per-IP rate limit, same no-enumeration anonymous branch). POST only, like the original.
export { POST } from "@/app/api/customer/verify-email/resend/route";
