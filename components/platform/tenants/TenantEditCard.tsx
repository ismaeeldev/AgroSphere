"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface TenantEditCardProps {
  tenantId: string;
  name: string;
  subdomain: string;
  businessCategory: string;
  businessRegistrationNumber: string | null;
  plan: string;
  customPriceOverride: number | null;
  customPriceOverrideReason: string | null;
  canEdit: boolean; // platform_owner only — platform_staff can view, never see the Edit toggle
}

export function TenantEditCard({
  tenantId,
  name,
  subdomain,
  businessCategory,
  businessRegistrationNumber,
  plan,
  customPriceOverride,
  customPriceOverrideReason,
  canEdit,
}: TenantEditCardProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formName, setFormName] = useState(name);
  const [formCategory, setFormCategory] = useState(businessCategory);
  const [formRegNumber, setFormRegNumber] = useState(businessRegistrationNumber ?? "");
  const [formPlan, setFormPlan] = useState(plan);
  const [formCustomPrice, setFormCustomPrice] = useState(
    customPriceOverride !== null ? String(customPriceOverride) : ""
  );
  const [formReason, setFormReason] = useState("");

  const planChanged = formPlan !== plan;

  async function handleSave() {
    setSubmitting(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        name: formName,
        businessCategory: formCategory,
        businessRegistrationNumber: formRegNumber || null,
        plan: formPlan,
      };
      if (formCustomPrice.trim() !== "") {
        body.customPriceOverride = Number(formCustomPrice);
        body.reason = formReason;
      } else if (customPriceOverride !== null) {
        // Explicit clear of a previously-set override.
        body.customPriceOverride = null;
      }

      const res = await fetch(`/api/super-admin/tenants/${tenantId}/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.message ?? "Something went wrong.");
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="rounded-2xl border-slate-200/90 shadow-xs">
      <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-4">
        <div>
          <CardTitle className="text-base font-bold text-slate-900 font-[family-name:var(--font-heading)]">
            Tenant Specification & Plan
          </CardTitle>
          <p className="mt-0.5 text-xs text-slate-500">
            Account registration identifiers and pricing configurations.
          </p>
        </div>
        {canEdit && !editing && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)} className="rounded-xl border-slate-200 text-xs font-semibold">
            Edit Details
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-5 pt-6">
        {!editing ? (
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
            <Field label="Store Legal Name" value={<span className="font-semibold text-slate-900">{name}</span>} />
            <Field
              label="Subdomain"
              value={
                <span className="font-mono text-xs text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                  {subdomain}.agrosphere.test
                </span>
              }
            />
            <Field label="Business Category" value={<span className="capitalize">{businessCategory}</span>} />
            <Field
              label="Registration Number"
              value={
                businessRegistrationNumber ? (
                  <span className="font-mono text-xs">{businessRegistrationNumber}</span>
                ) : (
                  <span className="text-slate-400">—</span>
                )
              }
            />
            <Field
              label="Subscription Tier"
              value={<span className="capitalize font-bold text-emerald-800">{plan}</span>}
            />
            {customPriceOverride !== null && (
              <div className="sm:col-span-2 flex flex-col gap-1 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                <dt className="text-xs font-bold uppercase tracking-wider text-emerald-800">Custom Negotiated Price Override</dt>
                <dd className="text-sm font-semibold text-emerald-950">
                  ${customPriceOverride.toFixed(2)} / month
                  {customPriceOverrideReason && (
                    <span className="mt-0.5 block text-xs font-normal text-emerald-800">
                      Reason: &ldquo;{customPriceOverrideReason}&rdquo;
                    </span>
                  )}
                </dd>
              </div>
            )}
          </dl>
        ) : (
          <div className="flex flex-col gap-4.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name" className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Company / Store Name
              </Label>
              <Input
                id="name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="h-10 rounded-xl"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="subdomain" className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Subdomain (Permanent)
              </Label>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100/80 px-3 py-2 text-sm text-slate-500 cursor-not-allowed">
                      <Lock className="size-3.5" aria-hidden />
                      <span className="font-mono">{subdomain}</span>
                    </div>
                  }
                />
                <TooltipContent>Subdomain is permanent and can never be changed once set.</TooltipContent>
              </Tooltip>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="category">Business category</Label>
              <Input id="category" value={formCategory} onChange={(e) => setFormCategory(e.target.value)} />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="regNumber">Business registration number</Label>
              <Input id="regNumber" value={formRegNumber} onChange={(e) => setFormRegNumber(e.target.value)} />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="plan">Plan</Label>
              <Select value={formPlan} onValueChange={(v) => v && setFormPlan(v)}>
                <SelectTrigger id="plan" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="startup">Startup</SelectItem>
                  <SelectItem value="standard">Standard</SelectItem>
                  <SelectItem value="business">Business</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* customPriceOverride only revealed when a plan change is actually in progress —
                per the UI Reference's "sales-negotiated custom deal" framing, this is a rare
                override tool, not a default part of every edit. */}
            {planChanged && (
              <div className="flex flex-col gap-3 rounded-lg border border-dashed p-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="customPrice">Negotiated price override (optional)</Label>
                  <Input
                    id="customPrice"
                    type="number"
                    step="0.01"
                    placeholder="Leave blank to use the new plan's list price"
                    value={formCustomPrice}
                    onChange={(e) => setFormCustomPrice(e.target.value)}
                  />
                </div>
                {formCustomPrice.trim() !== "" && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="reason">Reason (required, 10-500 characters)</Label>
                    <Textarea
                      id="reason"
                      value={formReason}
                      onChange={(e) => setFormReason(e.target.value)}
                      minLength={10}
                      maxLength={500}
                    />
                  </div>
                )}
              </div>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}

            <div className="mt-2 flex items-center gap-3">
              <Button onClick={handleSave} disabled={submitting} className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold">
                {submitting ? "Saving changes…" : "Save Changes"}
              </Button>
              <Button variant="ghost" onClick={() => setEditing(false)} disabled={submitting} className="rounded-xl">
                Cancel
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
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
