"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { parseApiError } from "@/lib/api-error";
import type { CropDTO } from "@/lib/dosage/shared";
import { CategoryIconPicker } from "@/components/dashboard/categories/CategoryIconPicker";
import { MultiplierInput, multiplierError } from "./MultiplierInput";

interface CropFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  crop: CropDTO | null; // null = create mode
  onSaved: (crop: CropDTO) => void;
}

export function CropFormDialog({ open, onOpenChange, crop, onSaved }: CropFormDialogProps) {
  const isEdit = !!crop;
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [multiplier, setMultiplier] = useState("1.0");
  const [touched, setTouched] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      setName(crop?.name ?? "");
      setIcon(crop?.icon ?? null);
      setMultiplier(crop ? String(crop.multiplier) : "1.0");
      setTouched(false);
      setNameError(null);
    }, 0);
    return () => clearTimeout(t);
  }, [open, crop]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!name.trim() || !icon || multiplierError(multiplier)) return;
    setSubmitting(true);
    try {
      const res = await fetch(isEdit ? `/api/dashboard/dosage-calculator/crops/${crop!.id}` : "/api/dashboard/dosage-calculator/crops", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), icon, multiplier: Number(multiplier) }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        if (apiError.error === "duplicate_crop_name") {
          setNameError(apiError.message);
          return;
        }
        throw apiError;
      }
      toast.success(isEdit ? "Crop updated." : "Crop added.");
      onOpenChange(false);
      onSaved(body.crop as CropDTO);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save crop.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit crop" : "Add crop"}</DialogTitle>
          <DialogDescription>
            {"The multiplier scales the base dose for this crop (for example Rice ×1.2)."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="crop-name">Name</Label>
            <Input
              id="crop-name"
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value);
                setNameError(null);
              }}
              aria-invalid={nameError || (touched && !name.trim()) ? true : undefined}
              aria-describedby={nameError || (touched && !name.trim()) ? "crop-name-error" : undefined}
              className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            />
            {nameError && <p id="crop-name-error" role="alert" className="text-sm text-destructive">{nameError}</p>}
            {!nameError && touched && !name.trim() && <p id="crop-name-error" role="alert" className="text-sm text-destructive">Enter a crop name.</p>}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Icon</Label>
            <CategoryIconPicker value={icon} onChange={setIcon} label="crop" />
            {touched && !icon && <p className="text-sm text-destructive">Choose an icon for this crop.</p>}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="crop-multiplier">Dose multiplier (0.1 to 5.0)</Label>
            <MultiplierInput
              id="crop-multiplier"
              value={multiplier}
              onChange={(v) => {
                setMultiplier(v);
                setTouched(true);
              }}
              showError={touched}
            />
          </div>

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? "Save changes" : "Add crop"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
