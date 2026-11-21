import Link from "next/link";
import { LinkIcon } from "lucide-react";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { ConsoleShell } from "@/components/auth/ConsoleShell";
import { AcceptInviteForm } from "@/components/platform/settings/AcceptInviteForm";
import { isStaffInviteUsable } from "@/lib/platform-settings/staff";

// Public (the layout exempts this path from the session guard): authorised only by the single-use token in the link.
export const dynamic = "force-dynamic";

export default async function AcceptInvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <ConsoleShell readout={false}>
      {token && (await isStaffInviteUsable(token)) ? (
        <AcceptInviteForm token={token} />
      ) : (
        <div role="alert" className="au-rise flex flex-col">
          <StateBadge tone="danger">
            <LinkIcon className="size-6" strokeWidth={1.5} aria-hidden="true" />
          </StateBadge>
          <div className="mt-5">
            <AuthHeader title="This invitation link is invalid or has expired" description="Ask a Platform Owner to send you a new invitation." />
          </div>
          <Link href="/super-admin/login" className="auth-btn mt-7">
            Back to sign in
          </Link>
        </div>
      )}
    </ConsoleShell>
  );
}

export const metadata = { title: "Accept invite | Super Admin" };
