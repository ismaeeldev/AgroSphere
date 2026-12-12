"use client";

import { useEffect, useRef, useState } from "react";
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
import { Field, FieldError, useFocusFirstInvalid } from "@/components/dashboard/ui/Field";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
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
  const submittingRef = useRef(false);
  const { formRef, requestFocus } = useFocusFirstInvalid();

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
    if (!name.trim() || !icon || multiplierError(multiplier) || submittingRef.current) {
      requestFocus();
      return;
    }
    submittingRef.current = true;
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
      toast.error(apiErrorMessage(err, "Could not save crop."));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit crop" : "Add crop"}</DialogTitle>
          <DialogDescription>
            {"The multiplier scales the base dose for this crop (for example Rice ×1.2)."}
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <Field label="Name" required error={nameError ?? (touched && !name.trim() ? "Enter a crop name." : undefined)}>
            {(p) => (
              <Input
                {...p}
                value={name}
                maxLength={60}
                autoComplete="off"
                onChange={(e) => {
                  setName(e.target.value);
                  setNameError(null);
                }}
              />
            )}
          </Field>

          <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/15 p-3.5 shadow-2xs">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Icon</span>
            <CategoryIconPicker value={icon} onChange={setIcon} label="crop" />
            <FieldError>{touched && !icon ? "Choose an icon for this crop." : undefined}</FieldError>
          </div>

          <Field label="Dose multiplier (0.1 to 5.0)">
            {(p) => (
              <MultiplierInput
                id={p.id}
                value={multiplier}
                onChange={(v) => {
                  setMultiplier(v);
                  setTouched(true);
                }}
                showError={touched}
              />
            )}
          </Field>

          <DialogFooter className="sticky -bottom-6 z-10 -mx-6 -mb-6 mt-1 border-t bg-card px-6 py-4 sm:-bottom-7 sm:-mx-7 sm:-mb-7 sm:px-7 max-sm:-bottom-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:-mb-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <DialogClose render={<Button type="button" variant="ghost" className="rounded-xl" />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting} className="rounded-xl shadow-xs transition-colors duration-150 motion-reduce:transition-none">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? "Save changes" : "Add crop"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
