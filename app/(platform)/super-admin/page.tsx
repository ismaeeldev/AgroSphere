import Link from "next/link";
import { Building2, ArrowRight, Activity, Users, Store, CheckCircle2, Clock, AlertTriangle } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";

export default async function SuperAdminPage() {
  const allTenants = await prisma.tenant.findMany({
    select: { status: true },
  }).catch(() => []);

  const totalTenants = allTenants.length;
  const activeTenants = allTenants.filter((t) => t.status === "active").length;
  const pendingTenants = allTenants.filter((t) => t.status === "pending").length;
  const suspendedTenants = allTenants.filter((t) => t.status === "suspended").length;

  return (
    <div className="flex flex-col gap-8 max-w-7xl animate-in fade-in-50 duration-200">
      <PageHeader
        title="Platform Command Center"
        description="Monitor multi-tenant merchant health, review pending farmer store applications, and orchestrate platform operations."
        actions={
          <Button
            nativeButton={false}
            render={<Link href="/super-admin/tenants" />}
            className="gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium shadow-sm transition-all active:scale-[0.98]"
          >
            <Store className="size-4" />
            Manage Tenants
            <ArrowRight className="size-4" />
          </Button>
        }
      />

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Stores"
          value={totalTenants}
          icon={Building2}
          description="Registered agricultural stores"
        />
        <StatCard
          title="Active Stores"
          value={activeTenants}
          icon={Activity}
          change={{
            value: totalTenants > 0 ? `${Math.round((activeTenants / totalTenants) * 100)}%` : "0%",
            trend: "up",
            label: "of total",
          }}
          description="Live and accepting orders"
        />
        <StatCard
          title="Pending Review"
          value={pendingTenants}
          icon={Clock}
          change={{
            value: pendingTenants > 0 ? "Action required" : "Clear",
            trend: pendingTenants > 0 ? "neutral" : "up",
          }}
          description="Awaiting regulatory review"
        />
        <StatCard
          title="Suspended Stores"
          value={suspendedTenants}
          icon={AlertTriangle}
          change={{
            value: `${suspendedTenants}`,
            trend: suspendedTenants > 0 ? "down" : "neutral",
            label: "restricted",
          }}
          description="Stores requiring resolution"
        />
      </div>

      {/* Quick Action Navigation Grid */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
        <h2 className="text-base font-bold text-slate-900 font-[family-name:var(--font-heading)]">
          Platform Operations Directory
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Jump to tenant governance, platform logs, and system controls.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Link
            href="/super-admin/tenants"
            className="group flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 transition-all hover:bg-emerald-50/50 hover:border-emerald-200 hover:shadow-xs"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-slate-900 group-hover:text-emerald-900">
                  Tenant Management
                </span>
                <ArrowRight className="size-4 text-slate-400 group-hover:text-emerald-700 group-hover:translate-x-0.5 transition-all" />
              </div>
              <p className="mt-2 text-xs text-slate-500 leading-relaxed">
                Review farmer applications, configure subscriptions, inspect order volume, or suspend non-compliant merchants.
              </p>
            </div>
            <div className="mt-4 text-[11px] font-semibold text-emerald-700">
              Browse {totalTenants} Tenants →
            </div>
          </Link>

          <Link
            href="/super-admin/mfa-setup"
            className="group flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 transition-all hover:bg-emerald-50/50 hover:border-emerald-200 hover:shadow-xs"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-slate-900 group-hover:text-emerald-900">
                  Hardware & MFA Security
                </span>
                <ArrowRight className="size-4 text-slate-400 group-hover:text-emerald-700 group-hover:translate-x-0.5 transition-all" />
              </div>
              <p className="mt-2 text-xs text-slate-500 leading-relaxed">
                Manage your two-factor authenticator enrollment, rotate TOTP secret keys, and confirm hardware compliance.
              </p>
            </div>
            <div className="mt-4 text-[11px] font-semibold text-emerald-700">
              Manage Security Keys →
            </div>
          </Link>

          <div className="flex flex-col justify-between rounded-xl border border-dashed border-slate-200 bg-slate-50/30 p-4 opacity-75">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-slate-700">
                  System Analytics
                </span>
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 uppercase">
                  Roadmap
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                Platform-wide aggregated GMV, tenant revenue share calculations, and cross-store analytical reports.
              </p>
            </div>
            <div className="mt-4 text-[11px] text-slate-400">
              Scheduled for subsequent release
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
