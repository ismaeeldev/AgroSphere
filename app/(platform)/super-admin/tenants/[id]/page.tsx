import { notFound } from "next/navigation";
import { withPlatformContext } from "@/lib/auth-db";
import { TenantHealthCard, type HealthSignal } from "@/components/platform/ui/TenantHealthCard";
import { buildHealthSignals } from "@/lib/tenant-health";
import { getTenantUsage } from "@/lib/billing/metering";
import { TenantRiskPanel } from "@/components/platform/tenants/TenantRiskPanel";
import { suggestReserveTier } from "@/lib/stripe-reserve";
import Link from "next/link";
import { AlertTriangle, ExternalLink, ArrowLeft } from "lucide-react";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { prisma } from "@/lib/prisma";
import { getPendingApplicationAge } from "@/lib/pending-application-age";
import { getOrderVolumesForTenants, getDisputeRatesForTenants, getLastActiveForTenants } from "@/lib/order-volume";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { ReviewChecklist } from "@/components/platform/tenants/ReviewChecklist";
import { RelatedApplicationsNotice } from "@/components/platform/tenants/RelatedApplicationsNotice";
import { findRelatedApplications } from "@/lib/tenant-related-applications";
import { InviteEmailFailedBanner } from "@/components/platform/tenants/InviteEmailFailedBanner";
import { tenantHost, tenantStoreUrl } from "@/lib/tenant-host";
import { TenantEditCard } from "@/components/platform/tenants/TenantEditCard";
import { ImpersonationLaunchDialog } from "@/components/platform/tenants/ImpersonationLaunchDialog";
import { SuspendDialog } from "@/components/platform/tenants/SuspendDialog";
import { ReactivateControl } from "@/components/platform/tenants/ReactivateControl";
import { OwnerMfaResetControl } from "@/components/platform/tenants/OwnerMfaResetControl";
import { DeleteTenantDialog } from "@/components/platform/tenants/DeleteTenantDialog";
import { RestoreTenantControl } from "@/components/platform/tenants/RestoreTenantControl";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const REASON_SUB_LABELS: Record<string, string> = {
  billing: "Billing",
  policy_violation: "Policy Violation",
  other: "Other",
};

export const metadata = { title: "Tenant details" };

const TENANT_DETAIL_SELECT = {
      id: true,
      name: true,
      subdomain: true,
      businessCategory: true,
      businessRegistrationNumber: true,
      plan: true,
      status: true,
      escalatedForReviewAt: true,
      escalationNote: true,
      pendingSince: true,
      createdAt: true,
      ownerName: true,
      ownerEmail: true,
      ownerEmailConfirmedAt: true,
      regulatoryReviewStatus: true,
      stripeReserveTier: true,
      stripeConnectAccountId: true,
      stripeOnboardingComplete: true,
      stripeDetailsSubmitted: true,
      stripeDeauthorizedAt: true,
      rejectionReason: true,
      inviteEmailFailedAt: true,
      customPriceOverride: true,
      customPriceOverrideReason: true,
      suspensionReason: true,
      suspensionReasonDetail: true,
      deletedAt: true,
      deletionRecoveryExpiresAt: true,
      hardDeletedAt: true,
} as const;

export default async function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // TTFB: the tenant read does not depend on the guard result (which redirects before anything renders), so start both together.
  const tenantQuery = prisma.tenant.findUnique({
    where: { id },
    select: TENANT_DETAIL_SELECT,
  });
  tenantQuery.catch(() => undefined); // avoid an unhandled rejection if the guard redirects first
  const guardCtx = await guardSettingsPage(["platform_owner", "platform_staff"]);
  const canEdit = guardCtx.session?.user?.roles?.includes("platform_owner") ?? false;
  const readActor = { id: guardCtx.session?.user?.id ?? null, name: guardCtx.session?.user?.name ?? guardCtx.session?.user?.email ?? "platform-admin" }; // SA-A-08

  const tenant = await tenantQuery;
  if (!tenant) notFound();

  // TTFB: every independent read runs in ONE Promise.all (was ~6 sequential Neon round trips, each with its own audit-write transaction).
  // Each source degrades on its own: a failure hides that figure/signal, never the page.
  type RegistryCheck = { evidence: string | null; checkedBy: string; checkedAt: string };
  const live = tenant.status === "active" || tenant.status === "suspended";
  const [regRow, orderVolumes, disputeMap, usage, lastActiveMap, openInv] = await Promise.all([
    tenant.status !== "pending" && tenant.status !== "rejected"
      ? withPlatformContext((tx) => tx.auditLog.findFirst({ where: { targetId: tenant.id, action: AUDIT_ACTIONS.TENANT_APPROVED }, orderBy: { createdAt: "desc" }, select: { metadata: true } })).catch((err) => { console.error("[tenant detail] registry evidence read failed", err); return null; })
      : null,
    tenant.status !== "pending" ? getOrderVolumesForTenants([tenant.id], readActor).catch((err) => { console.error("[tenant detail] order volume query failed", err); return {} as Record<string, number>; }) : ({} as Record<string, number>),
    live ? getDisputeRatesForTenants([tenant.id], readActor).catch((err) => { console.error("[tenant detail] dispute rate query failed", err); return null; }) : null,
    live ? getTenantUsage(tenant.id).catch(() => null) : null,
    live ? getLastActiveForTenants([tenant.id], readActor).catch(() => null) : null,
    live ? prisma.platformInvoice.count({ where: { tenantId: tenant.id, status: "open" } }).catch(() => null) : null,
  ]);
  const registryCheck = ((regRow?.metadata as { registryCheck?: RegistryCheck } | null)?.registryCheck ?? null) as RegistryCheck | null;
  const age = tenant.status === "pending" ? getPendingApplicationAge(tenant) : null;
  const orderVolume = orderVolumes[tenant.id] ?? 0;
  const dispute = disputeMap?.[tenant.id] ?? { paidOrders: 0, disputed: 0, rate: null as number | null };
  const healthSignals: HealthSignal[] | null = live
    ? buildHealthSignals({
        usage,
        stripe: tenant,
        lastActive: lastActiveMap ? (lastActiveMap[tenant.id] ?? null) : undefined,
        openInvoices: openInv,
        disputeRate: dispute.rate,
        paidOrders: dispute.paidOrders,
        reserveTier: tenant.stripeReserveTier,
      })
    : null;

  // F-109 / F-712: earlier applications with the same registration number or owner email (hint for the reviewer; failure to look never breaks the page).
  const related = tenant.status === "pending" ? await findRelatedApplications(tenant.id).catch(() => []) : [];

  return (
    <div className="flex max-w-7xl flex-col gap-8">
      {tenant.status === "active" && tenant.inviteEmailFailedAt && (
        <InviteEmailFailedBanner tenantId={tenant.id} ownerEmail={tenant.ownerEmail} />
      )}
      <RelatedApplicationsNotice items={related} />
      {tenant.escalatedForReviewAt && (
        <div role="status" className="rounded-lg border border-warning/50 bg-warning/15 px-4 py-3 text-sm text-foreground">
          Flagged for closer review on {tenant.escalatedForReviewAt.toISOString().slice(0, 10)} (UTC). {tenant.escalationNote}
        </div>
      )}

      <PageHeader
        title={tenant.name}
        description={
          <div className="flex items-center gap-2 font-mono text-xs sm:text-sm text-muted-foreground">
            <span>{tenantStoreUrl(tenant.subdomain)}</span>
            <span className="text-muted-foreground">·</span>
            <span className="font-sans capitalize text-muted-foreground font-medium">{tenant.businessCategory || "General Merchant"}</span>
          </div>
        }
        badge={
          <div className="flex items-center gap-2">
            {!(tenant.deletedAt && !tenant.hardDeletedAt) && (
              <StatusBadge status={tenant.deletedAt ? "destructive" : tenant.status}>
                {tenant.deletedAt
                  ? "Deleted"
                  : tenant.status === "suspended" && tenant.suspensionReason
                    ? `Suspended - ${REASON_SUB_LABELS[tenant.suspensionReason] ?? tenant.suspensionReason}`
                    : tenant.status}
              </StatusBadge>
            )}
            {tenant.deletedAt && !tenant.hardDeletedAt && (
              <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40 font-semibold text-xs">
                Deleted — recovery window ends {tenant.deletionRecoveryExpiresAt?.toISOString().slice(0, 10)}
              </Badge>
            )}
          </div>
        }
        breadcrumbs={[
          { label: "Platform", href: "/super-admin" },
          { label: "Tenants", href: "/super-admin/tenants" },
          { label: tenant.name },
        ]}
        actions={
          <div className="flex items-center gap-2.5">
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={<Link href="/super-admin/tenants" />}
              className="min-h-11 gap-2 border-input text-foreground hover:bg-muted rounded-md"
            >
              <ArrowLeft className="size-3.5" />
              Back
            </Button>
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={<a href={tenantStoreUrl(tenant.subdomain)} target="_blank" rel="noreferrer" />}
              className="min-h-11 gap-2 border-input text-foreground hover:bg-muted rounded-md"
            >
              <ExternalLink className="size-3.5 text-muted-foreground" />
              Visit Store
            </Button>
          </div>
        }
      />

      {tenant.status === "pending" ? (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <Card className="rounded-xl border shadow-2xs">
            <CardHeader className="border-b border-border pb-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base font-bold text-foreground font-[family-name:var(--font-heading)]">
                  Store Application Dossier
                </CardTitle>
                <span className="rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-foreground border border-warning/50">
                  Pending Verification
                </span>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <dl className="grid grid-cols-1 gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
                <Field label="Applicant Owner" value={`${tenant.ownerName ?? "—"} (${tenant.ownerEmail ?? "no email"})`} />
                <Field label="Business Category" value={<span className="capitalize">{tenant.businessCategory}</span>} />
                <Field label="Target Plan" value={<span className="capitalize font-semibold text-primary-ink">{tenant.plan}</span>} />
                <Field
                  label="Submission Date"
                  value={(tenant.pendingSince ?? tenant.createdAt).toISOString().slice(0, 10)}
                />
                <Field
                  label="Review Aging"
                  value={
                    age?.isOverdue ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-bold text-destructive border border-destructive/40">
                        <AlertTriangle className="size-3.5" aria-hidden />
                        {age.businessDays} business days (overdue)
                      </span>
                    ) : (
                      <span className="font-medium text-foreground">{age?.businessDays ?? 0} business days</span>
                    )
                  }
                />
                <Field
                  label="Regulatory Self-Declaration"
                  value={
                    tenant.regulatoryReviewStatus === "pending" ? (
                      <Badge variant="outline" className="bg-warning/15 text-foreground border-warning/50 font-semibold gap-1 text-[11px]">
                        Restricted-use declared
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground font-medium">Standard merchant application</span>
                    )
                  }
                />
              </dl>
            </CardContent>
          </Card>
          <ReviewChecklist tenantId={tenant.id} businessRegistrationNumber={tenant.businessRegistrationNumber} ownerEmailConfirmed={tenant.ownerEmailConfirmedAt !== null} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="flex flex-col gap-6 lg:col-span-2">
            {tenant.status === "rejected" && tenant.rejectionReason && (
              <div className="min-w-0 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-foreground [overflow-wrap:anywhere] whitespace-pre-wrap">
                <span className="font-bold text-foreground">Application Rejection Note: </span>
                {tenant.rejectionReason}
              </div>
            )}
            <TenantEditCard
              tenantId={tenant.id}
              name={tenant.name}
              subdomain={tenant.subdomain}
              host={tenantHost(tenant.subdomain)}
              businessCategory={tenant.businessCategory}
              businessRegistrationNumber={tenant.businessRegistrationNumber}
              plan={tenant.plan}
              customPriceOverride={tenant.customPriceOverride ? Number(tenant.customPriceOverride) : null}
              customPriceOverrideReason={tenant.customPriceOverrideReason}
              canEdit={canEdit}
            />
          </div>

          <div className="flex flex-col gap-6">
            {/* Order Volume Stat Tile */}
            <div className="rounded-xl border bg-card p-5 shadow-2xs">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Total Store Volume</div>
              <p className="mt-2 text-3xl font-bold tracking-tight text-foreground tabular-nums">
                {orderVolume.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Total orders (all statuses)</p>
            </div>

            {registryCheck && (
              <div className="rounded-xl border bg-card p-4 text-sm shadow-2xs">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Registry check</div>
                <p className="mt-1 [overflow-wrap:anywhere]">{registryCheck.evidence ?? "No evidence text recorded."}</p>
                <p className="mt-1 text-xs text-muted-foreground">Checked by {registryCheck.checkedBy} on {registryCheck.checkedAt.slice(0, 10)}</p>
              </div>
            )}

            {healthSignals && <TenantHealthCard name={`${tenant.name} health`} signals={healthSignals} />}

            {tenant.status !== "rejected" && (
              <Card className="rounded-xl border shadow-2xs">
                <CardHeader className="border-b border-border pb-3">
                  <CardTitle className="text-sm font-bold text-foreground font-[family-name:var(--font-heading)]">Risk &amp; compliance</CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <TenantRiskPanel
                    tenantId={tenant.id}
                    regulatoryReviewStatus={tenant.regulatoryReviewStatus}
                    reserveTier={tenant.stripeReserveTier}
                    canEdit={canEdit && tenant.deletedAt === null}
                    disputeRate={dispute.rate}
                    paidOrders={dispute.paidOrders}
                    disputed={dispute.disputed}
                    suggestedTier={suggestReserveTier(dispute.paidOrders, dispute.disputed, tenant.stripeReserveTier)}
                  />
                </CardContent>
              </Card>
            )}

            {/* Quick Actions Panel */}
            <Card className="rounded-xl border shadow-2xs">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-sm font-bold text-foreground font-[family-name:var(--font-heading)]">
                  Tenant Governance
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 pt-4">
                {/* Suspended tenants stay impersonable (5.5 edge case: support must be able to look); deleted/pending/rejected ones are not. */}
                {tenant.deletedAt === null && (tenant.status === "active" || tenant.status === "suspended") && <ImpersonationLaunchDialog tenantId={tenant.id} />}

                {canEdit && tenant.deletedAt === null && tenant.status === "suspended" && (
                  <ReactivateControl
                    tenantId={tenant.id}
                    tenantName={tenant.name}
                    suspensionReason={tenant.suspensionReason ?? "other"}
                  />
                )}
                {canEdit && tenant.deletedAt === null && (tenant.status === "active" || tenant.status === "suspended") && <OwnerMfaResetControl tenantId={tenant.id} tenantName={tenant.name} />}
                {canEdit && tenant.deletedAt === null && tenant.status === "active" && (
                  <SuspendDialog tenantId={tenant.id} />
                )}
                {canEdit && tenant.deletedAt !== null && tenant.hardDeletedAt === null && (
                  <RestoreTenantControl
                    tenantId={tenant.id}
                    wasSuspendedBeforeDeletion={tenant.status === "suspended"}
                  />
                )}
                {canEdit && tenant.deletedAt === null && (
                  <DeleteTenantDialog tenantId={tenant.id} subdomain={tenant.subdomain} />
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}
