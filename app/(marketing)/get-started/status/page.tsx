import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { prisma } from "@/lib/prisma";
import { verifyStatusToken } from "@/lib/application-status-token";
import { WITHDRAWN_REASON } from "@/lib/applications/withdraw";
import { Container } from "@/components/shared/Container";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ApplicationPendingView } from "@/components/marketing/ApplicationPendingView";
import { WithdrawApplicationButton } from "@/components/marketing/WithdrawApplicationButton";
import { EditApplicationForm } from "@/components/marketing/EditApplicationForm";
import { ResendStatusLinkForm } from "@/components/marketing/ResendStatusLinkForm";

// The URL carries a bearer-style status token: never indexed, never leaked through the Referer header.
export const metadata: Metadata = {
  title: "Application status",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const STATUS_LABEL: Record<string, string> = {
  pending: "Under review",
  active: "Approved",
  rejected: "Not approved",
  suspended: "Suspended",
  cancelled: "Cancelled",
};
const statusLabel = (s: string) => STATUS_LABEL[s] ?? "Unknown";
// An applicant-withdrawn application is stored as `rejected` with a fixed reason (lib/applications/withdraw.ts); to the applicant it is "Withdrawn", not "Not approved".
const isWithdrawn = (t: { status: string; rejectionReason: string | null }) => t.status === "rejected" && t.rejectionReason === WITHDRAWN_REASON;

// Calendar date of submission, pinned to UTC (same reason as the legal pages: no server/browser day drift). Null when missing or invalid.
function submittedOn(d: Date | null | undefined): string | null {
  if (!d) return null;
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

// Token-gated application-status page (SRS 1.5 / 2.2.1b). Tenant has NO RLS policy (it's the
// root identity table — see Module 2.6's own policy list, which never includes Tenant among
// either the standard tenant_isolation tables or the modified-policy tables), so this is a
// plain, unwrapped Prisma query — no withTenantContext/withPlatformContext needed, matching how
// this same table is already queried elsewhere in this sub-module (check-subdomain, submit).
//
// `rejected` added to TenantStatus by Module 5.2 (the approve/reject review workflow that
// actually sets it) — this page's rejected branch below, with the reason + reapply link per SRS
// 2.2.1c, closes the gap this file's own comment used to flag as outstanding.
export default async function ApplicationStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; confirmed?: string }>;
}) {
  const { token, confirmed } = await searchParams;
  const tenantId = token ? verifyStatusToken(token) : null;

  const found = tenantId
    ? await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, status: true, pendingSince: true, rejectionReason: true, subdomain: true, deletedAt: true, ownerEmail: true, plan: true },
      })
    : null;
  // F-123: a deleted tenant has no application any more: it must not show its name or an "Approved" status, exactly like an unknown link.
  const tenant = found && !found.deletedAt ? found : null;

  // SRS 2.2.1b: an approved applicant is sent straight to their new dashboard login.
  if (tenant?.status === "active" && !tenant.deletedAt) redirect(`${tenantStoreUrl(tenant.subdomain)}/dashboard/login`);

  return (
    <div className="pb-24 pt-32">
      <Container>
        <Card className="mk-rise mk-rise-1 mx-auto max-w-xl rounded-3xl p-8 text-center shadow-[0_30px_70px_-40px_rgba(16,64,32,0.45)] sm:p-10">
          {!tenant ? (
            <>
              <h1 className="font-display text-2xl font-semibold text-foreground">Link not found</h1>
              <p className="mt-2 text-muted-foreground">
                This application status link is invalid or has expired. Check that you opened the full link from your confirmation, or ask us for a new one and we will email it to the address on your application.
              </p>
              <Link href="/contact" className="mk-cta mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-action px-6 text-sm font-semibold text-white outline-none hover:bg-brand-action-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                Contact Sales for a new link
              </Link>
              <ResendStatusLinkForm />
            </>
          ) : (
            <>
              {confirmed === "1" && (
                <p role="status" className="mb-5 rounded-xl border border-secondary/30 bg-secondary/10 p-3 text-sm font-medium text-primary-ink">Thanks, your email address is confirmed.</p>
              )}
              <h1 className="font-display text-2xl font-semibold text-foreground [overflow-wrap:anywhere]">{tenant.name}</h1>
              <p className="mt-4 flex items-center justify-center gap-2 text-lg">
                Status: <Badge variant={tenant.status === "active" ? "default" : (tenant.status === "rejected" && !isWithdrawn(tenant)) || tenant.status === "suspended" ? "destructive" : "secondary"}>{isWithdrawn(tenant) ? "Withdrawn" : statusLabel(tenant.status)}</Badge>
              </p>
              {tenant.status === "pending" && (
                <>
                <ApplicationPendingView name={tenant.name} ownerEmail={tenant.ownerEmail} submitted={submittedOn(tenant.pendingSince)} />
                {token && <EditApplicationForm token={token} ownerEmail={tenant.ownerEmail} plan={tenant.plan} />}
                {token && <WithdrawApplicationButton token={token} />}
                </>
              )}
              {tenant.status === "active" && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Your application has been approved — welcome to AgroSphere.
                </p>
              )}
              {isWithdrawn(tenant) && (
                <>
                  <p className="mt-2 text-sm text-muted-foreground">
                    You withdrew this application. Your store name and address are free again, so you can apply again with corrected details whenever you like.
                  </p>
                  <Link
                    href="/get-started"
                    className="mx-auto mt-4 flex min-h-11 w-fit items-center text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
                  >
                    Submit a new application →
                  </Link>
                </>
              )}
              {tenant.status === "rejected" && !isWithdrawn(tenant) && (
                <>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Unfortunately, we&apos;re unable to approve this application right now.
                  </p>
                  {tenant.rejectionReason && (
                    <p className="mt-3 rounded-md border bg-muted/30 p-3 text-left text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
                      <span className="font-medium">Reason: </span>
                      {tenant.rejectionReason}
                    </p>
                  )}
                  <Link
                    href="/get-started"
                    className="mx-auto mt-4 flex min-h-11 w-fit items-center text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
                  >
                    Submit a new application →
                  </Link>
                </>
              )}
              {tenant.status === "suspended" && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Your account is currently suspended. <Link href="/contact" className="font-medium text-primary-ink underline-offset-4 hover:underline">Contact Sales</Link> if you have questions.
                </p>
              )}
              {tenant.status === "cancelled" && (
                <p className="mt-2 text-sm text-muted-foreground">
                  This application was cancelled.
                </p>
              )}
            </>
          )}
        </Card>
      </Container>
    </div>
  );
}
