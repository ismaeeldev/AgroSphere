import Link from "next/link";
import { ShieldAlert, ArrowLeft, LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function SuperAdminForbiddenPage() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 py-12 text-center">
      <div className="relative mb-6">
        <div className="absolute -inset-2 rounded-full bg-red-100/60 blur-md" />
        <div className="relative flex size-20 items-center justify-center rounded-2xl border border-red-200/80 bg-red-50 text-red-600 shadow-inner">
          <ShieldAlert className="size-10 stroke-[1.75]" />
        </div>
      </div>

      <div className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-red-700">
        HTTP 403 · Access Restricted
      </div>

      <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl font-[family-name:var(--font-heading)]">
        Platform Area Forbidden
      </h1>

      <p className="mt-2.5 max-w-md text-sm text-slate-500 leading-relaxed">
        Your current session credentials lack the required <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">platform_owner</code> or <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">platform_staff</code> role permissions to access this control surface.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Button
          nativeButton={false}
          variant="default"
          render={<Link href="/super-admin" />}
          className="gap-2 bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm"
        >
          <ArrowLeft className="size-4" />
          Back to Dashboard
        </Button>
        <Button
          nativeButton={false}
          variant="outline"
          render={<a href="mailto:security@agrosphere.test" />}
          className="gap-2 border-slate-300 text-slate-700 hover:bg-slate-50"
        >
          <LifeBuoy className="size-4 text-slate-400" />
          Contact Security Ops
        </Button>
      </div>

      <div className="mt-12 text-xs text-slate-400">
        Incident logged for audit compliance · Session verified
      </div>
    </div>
  );
}
