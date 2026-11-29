"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TOAST_DURATION } from "@/lib/toasts";

export function NewTenantForm({ categories }: { categories: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/super-admin/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: f.get("companyName"),
          subdomain: f.get("subdomain"),
          ownerName: f.get("ownerName"),
          ownerEmail: f.get("ownerEmail"),
          businessCategory: f.get("businessCategory"),
          businessRegistrationNumber: (f.get("businessRegistrationNumber") as string) || null,
          plan: f.get("plan"),
          restrictedUse: f.get("restrictedUse") === "on",
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = body?.message ?? "Could not create the tenant.";
        setError(msg);
        toast.error(msg, { duration: TOAST_DURATION.error });
        return;
      }
      toast.success("Pending tenant created.", { duration: TOAST_DURATION.success });
      router.push(`/super-admin/tenants/${body.id}`);
    } catch {
      const msg = "Network error. Please try again.";
      setError(msg);
      toast.error(msg, { duration: TOAST_DURATION.error });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="rounded-xl border shadow-2xs">
      <CardContent className="pt-6">
        <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5"><Label htmlFor="companyName">Company name</Label><Input id="companyName" name="companyName" required minLength={2} maxLength={120} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="subdomain">Subdomain (permanent)</Label><Input id="subdomain" name="subdomain" required maxLength={63} pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?" /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="ownerName">Owner name</Label><Input id="ownerName" name="ownerName" required minLength={2} maxLength={120} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="ownerEmail">Owner email</Label><Input id="ownerEmail" name="ownerEmail" type="email" required maxLength={254} /></div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="businessCategory">Business category</Label>
            <NativeSelect id="businessCategory" name="businessCategory" required defaultValue={categories[0]}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="plan">Plan</Label>
            <NativeSelect id="plan" name="plan" required defaultValue="startup">
              <option value="startup">Startup</option><option value="standard">Standard</option><option value="business">Business</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="businessRegistrationNumber">Business registration number</Label><Input id="businessRegistrationNumber" name="businessRegistrationNumber" maxLength={200} /></div>
          <label className="flex cursor-pointer items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="restrictedUse" className="size-4 cursor-pointer accent-primary" /> Sells restricted-use pesticide products (starts the compliance review)</label>
          {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
          <div className="sm:col-span-2"><Button type="submit" disabled={busy} className="min-h-11">{busy ? "Creating..." : "Create pending tenant"}</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}
