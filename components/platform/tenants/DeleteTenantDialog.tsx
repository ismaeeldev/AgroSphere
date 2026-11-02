"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

// The highest-friction action in the entire Super Admin interface. Reuses the shared
// ConfirmDialog (already supports exact, case-sensitive typed confirmation — no trim/lowercase
// leniency, per `value === confirmationText` — so no second, one-off typed-confirm component was
// needed here).
export function DeleteTenantDialog({ tenantId, subdomain }: { tenantId: string; subdomain: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setError(null);
    const res = await fetch(`/api/super-admin/tenants/${tenantId}/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmSubdomain: subdomain }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      setError(body?.message ?? "Could not delete this tenant.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3">
      <ConfirmDialog
        trigger={
          <Button variant="outline" size="sm" className="w-full justify-start rounded-xl border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 hover:text-rose-800">
            Permanently Delete Tenant
          </Button>
        }
        title="Permanently Delete Merchant Tenant"
        description={`This will begin a strict 30-day recovery window for ${subdomain}. Type the exact subdomain below to confirm irreversible deletion.`}
        confirmationText={subdomain}
        confirmLabel="Permanently Delete Store"
        variant="destructive"
        onConfirm={handleDelete}
      />
      {error && <p className="text-sm text-destructive font-medium">{error}</p>}
      <div className="rounded-xl border border-rose-200/90 bg-rose-50/70 p-4 text-xs text-rose-900 leading-relaxed shadow-2xs">
        <p className="mb-2 flex items-center gap-1.5 font-bold text-rose-950">
          <AlertTriangle className="size-4 shrink-0 text-rose-600" aria-hidden />
          Permanent Deletion Consequences
        </p>
        <ul className="list-disc space-y-1 pl-4.5 text-rose-800">
          <li>Every affected customer will immediately receive an automated data-export archive email.</li>
          <li>The storefront and admin dashboard become completely inaccessible immediately.</li>
          <li>
            After the 30-day recovery window: staff credentials and AI/document data are permanently purged, and the subdomain is retired.
          </li>
        </ul>
      </div>
    </div>
  );
}
