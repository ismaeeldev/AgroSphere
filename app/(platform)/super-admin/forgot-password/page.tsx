import { ConsoleShell } from "@/components/auth/ConsoleShell";
import { ForgotPasswordForm } from "@/components/storefront/auth/ForgotPasswordForm";

// Public: asks for a single-use reset link for a platform_owner / platform_staff account (email alone, answered generically).
export const dynamic = "force-dynamic";
export const metadata = { title: "Forgot platform password", robots: { index: false, follow: false } };

export default function PlatformForgotPasswordPage() {
  return (
    <ConsoleShell readout={false}>
      <ForgotPasswordForm signInHref="/super-admin/login" endpoint="/api/platform-auth/reset-password/request" />
    </ConsoleShell>
  );
}
