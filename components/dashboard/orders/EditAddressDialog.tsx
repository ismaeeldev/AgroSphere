"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

// F-244: staff correct the delivery address before the order ships (PATCH /api/dashboard/orders/[id]/address).
export const ADDRESS_EDIT_STATUSES = ["pending", "payment_confirmed", "payment_confirmed_oversold", "processing"];

export interface EditableAddress {
  fullName?: string;
  phone?: string;
  line1?: string;
  line2?: string;
  landmark?: string;
  gpsPin?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
}

const FIELDS: { key: keyof EditableAddress; label: string; autoComplete: string }[] = [
  { key: "fullName", label: "Recipient name", autoComplete: "off" },
  { key: "phone", label: "Phone", autoComplete: "off" },
  { key: "line1", label: "Street address or farm name", autoComplete: "off" },
  { key: "line2", label: "Address line 2", autoComplete: "off" },
  { key: "landmark", label: "Village, landmark or directions", autoComplete: "off" },
  { key: "gpsPin", label: "GPS pin (latitude,longitude)", autoComplete: "off" },
  { key: "city", label: "Town or city", autoComplete: "off" },
  { key: "region", label: "Region or state", autoComplete: "off" },
  { key: "postalCode", label: "Postal code", autoComplete: "off" },
  { key: "country", label: "Country", autoComplete: "off" },
];

export function EditAddressDialog({ orderId, address, open, onOpenChange, onSaved }: { orderId: string; address: EditableAddress; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [form, setForm] = useState<EditableAddress>(address);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/address`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(apiErrorMessage(parseApiError(body), "Could not save the address."));
        return;
      }
      toast.success("Delivery address updated");
      onOpenChange(false);
      onSaved();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit delivery address</DialogTitle>
          <DialogDescription>Correct the address before the order ships. The change is recorded in the order notes and the invoice is regenerated.</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.key} className="flex flex-col gap-1.5">
              <Label htmlFor={`addr-${f.key}`}>{f.label}</Label>
              <Input id={`addr-${f.key}`} value={form[f.key] ?? ""} autoComplete={f.autoComplete} onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))} />
            </div>
          ))}
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null} Save address
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
