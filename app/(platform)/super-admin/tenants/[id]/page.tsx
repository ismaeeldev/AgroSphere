import { notFound } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ExternalLink, ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getPendingApplicationAge } from "@/lib/pending-application-age";
import { getOrderVolumesForTenants } from "@/lib/order-volume";
import { guardSuperAdminRoute } from "@/lib/guards";
import { ReviewChecklist } from "@/components/platform/tenants/ReviewChecklist";
import { InviteEmailFailedBanner } from "@/components/platform/tenants/InviteEmailFailedBanner";
import { TenantEditCard } from "@/components/platform/tenants/TenantEditCard";
import { ImpersonationLaunchDialog } from "@/components/platform/tenants/ImpersonationLaunchDialog";
import { SuspendDialog } from "@/components/platform/tenants/SuspendDialog";
import { ReactivateControl } from "@/components/platform/tenants/ReactivateControl";
import { DeleteTenantDialog } from "@/components/platform/tenants/DeleteTenantDialog";
import { RestoreTenantControl } from "@/components/platform/tenants/RestoreTenantControl";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const REASON_SUB_LABELS: Record<string, string> = {
  billing: "Billing Issue",
  policy_violation: "Policy Violation",
  other: "Other",
};

export default async function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guardCtx = await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
  const canEdit = guardCtx.session?.user?.roles?.includes("platform_owner") ?? false;

  const tenant = await prisma.tenant.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      subdomain: true,
      businessCategory: true,
      businessRegistrationNumber: true,
      plan: true,
      status: true,
      pendingSince: true,
      createdAt: true,
      ownerName: true,
      ownerEmail: true,
      regulatoryReviewStatus: true,
      rejectionReason: true,
      inviteEmailFailedAt: true,
      customPriceOverride: true,
      customPriceOverrideReason: true,
      suspensionReason: true,
      suspensionReasonDetail: true,
      deletedAt: true,
      deletionRecoveryExpiresAt: true,
      hardDeletedAt: true,
    },
  });
  if (!tenant) notFound();

  const age = tenant.status === "pending" ? getPendingApplicationAge(tenant) : null;
  const orderVolumes = tenant.status !== "pending" ? await getOrderVolumesForTenants([tenant.id]) : {};
  const orderVolume = orderVolumes[tenant.id] ?? 0;

  return (
    <div className="flex flex-col gap-8 max-w-7xl animate-in fade-in-50 duration-200">
      {tenant.inviteEmailFailedAt && <InviteEmailFailedBanner tenantId={tenant.id} />}

      <PageHeader
        title={tenant.name}
        description={
          <div className="flex items-center gap-2 font-mono text-xs sm:text-sm text-slate-500">
            <span>https://{tenant.subdomain}.agrosphere.test</span>
            <span className="text-slate-300">·</span>
            <span className="font-sans capitalize text-slate-600 font-medium">{tenant.businessCategory || "General Merchant"}</span>
          </div>
        }
        badge={
          <div className="flex items-center gap-2">
            <StatusBadge status={tenant.status}>
              {tenant.status === "suspended" && tenant.suspensionReason
                ? `Suspended (${REASON_SUB_LABELS[tenant.suspensionReason] ?? tenant.suspensionReason})`
                : tenant.status}
            </StatusBadge>
            {tenant.deletedAt && !tenant.hardDeletedAt && (
              <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-300 font-semibold text-xs">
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
              className="gap-2 border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl"
            >
              <ArrowLeft className="size-3.5" />
              Back
            </Button>
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={<a href={`https://${tenant.subdomain}.agrosphere.com`} target="_blank" rel="noreferrer" />}
              className="gap-2 border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl"
            >
              <ExternalLink className="size-3.5 text-slate-400" />
              Visit Store
            </Button>
          </div>
        }
      />

      {tenant.status === "pending" ? (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <Card className="rounded-2xl border-slate-200/90 shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base font-bold text-slate-900 font-[family-name:var(--font-heading)]">
                  Store Application Dossier
                </CardTitle>
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 border border-amber-200">
                  Pending Verification
                </span>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <dl className="grid grid-cols-1 gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
                <Field label="Applicant Owner" value={`${tenant.ownerName ?? "—"} (${tenant.ownerEmail ?? "no email"})`} />
                <Field label="Business Category" value={<span className="capitalize">{tenant.businessCategory}</span>} />
                <Field label="Target Plan" value={<span className="capitalize font-semibold text-emerald-800">{tenant.plan}</span>} />
                <Field
                  label="Submission Date"
                  value={(tenant.pendingSince ?? tenant.createdAt).toISOString().slice(0, 10)}
                />
                <Field
                  label="Review Aging"
                  value={
                    age?.isOverdue ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-bold text-rose-700 border border-rose-200">
                        <AlertTriangle className="size-3.5" aria-hidden />
                        {age.businessDays} business days (overdue)
                      </span>
                    ) : (
                      <span className="font-medium text-slate-700">{age?.businessDays ?? 0} business days</span>
                    )
                  }
                />
                <Field
                  label="Regulatory Self-Declaration"
                  value={
                    tenant.regulatoryReviewStatus === "pending" ? (
                      <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 font-semibold gap-1 text-[11px]">
                        Restricted-use declared
                      </Badge>
                    ) : (
                      <span className="text-slate-400 font-medium">Standard merchant application</span>
                    )
                  }
                />
              </dl>
            </CardContent>
          </Card>
          <ReviewChecklist tenantId={tenant.id} businessRegistrationNumber={tenant.businessRegistrationNumber} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="flex flex-col gap-6 lg:col-span-2">
            {tenant.status === "rejected" && tenant.rejectionReason && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5 text-sm text-rose-900 shadow-xs">
                <span className="font-bold text-rose-950">Application Rejection Note: </span>
                {tenant.rejectionReason}
              </div>
            )}
            <TenantEditCard
              tenantId={tenant.id}
              name={tenant.name}
              subdomain={tenant.subdomain}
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
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Total Store Volume</div>
              <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                {orderVolume.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-500">Completed platform customer orders</p>
            </div>

            {/* Quick Actions Panel */}
            <Card className="rounded-2xl border-slate-200/90 shadow-xs">
              <CardHeader className="border-b border-slate-100 pb-3">
                <CardTitle className="text-sm font-bold text-slate-900 font-[family-name:var(--font-heading)]">
                  Tenant Governance
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 pt-4">
                <ImpersonationLaunchDialog tenantId={tenant.id} />

                {canEdit && tenant.deletedAt === null && tenant.status === "suspended" && (
                  <ReactivateControl
                    tenantId={tenant.id}
                    tenantName={tenant.name}
                    suspensionReason={tenant.suspensionReason ?? "other"}
                  />
                )}
                {canEdit && tenant.deletedAt === null && tenant.status !== "suspended" && (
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
