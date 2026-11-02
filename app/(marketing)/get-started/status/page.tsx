import { prisma } from "@/lib/prisma";
import { verifyStatusToken } from "@/lib/application-status-token";
import { Container } from "@/components/shared/Container";
import { Card } from "@/components/ui/card";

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
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const tenantId = token ? verifyStatusToken(token) : null;

  const tenant = tenantId
    ? await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, status: true, pendingSince: true, rejectionReason: true },
      })
    : null;

  return (
    <div className="py-20">
      <Container>
        <Card className="mx-auto max-w-lg p-8 text-center">
          {!tenant ? (
            <>
              <h1 className="text-2xl font-bold">Link not found</h1>
              <p className="mt-2 text-muted-foreground">
                This application status link is invalid or has expired.
              </p>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold">{tenant.name}</h1>
              <p className="mt-4 text-lg">
                Status: <span className="font-semibold capitalize">{tenant.status}</span>
              </p>
              {tenant.status === "pending" && (
                <p className="mt-2 text-sm text-muted-foreground">
                  We&apos;re reviewing your application and will be in touch soon.
                </p>
              )}
              {tenant.status === "active" && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Your application has been approved — welcome to AgroSphere.
                </p>
              )}
              {tenant.status === "rejected" && (
                <>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Unfortunately, we&apos;re unable to approve this application right now.
                  </p>
                  {tenant.rejectionReason && (
                    <p className="mt-3 rounded-md border bg-muted/30 p-3 text-left text-sm">
                      <span className="font-medium">Reason: </span>
                      {tenant.rejectionReason}
                    </p>
                  )}
                  <a
                    href="/get-started"
                    className="mt-4 inline-block text-sm font-medium text-secondary hover:underline"
                  >
                    Submit a new application →
                  </a>
                </>
              )}
              {tenant.status === "suspended" && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Your account is currently suspended. Contact Sales if you have questions.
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
