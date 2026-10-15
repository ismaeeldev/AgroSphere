import { useFormContext } from "react-hook-form";
import { Info } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface FormFieldProps {
  name: string;
  label: string;
  required?: boolean;
  tooltip?: string;
  description?: string;
  children: React.ReactNode;
}

export function FormField({ name, label, required, tooltip, description, children }: FormFieldProps) {
  const { formState } = useFormContext();
  const error = formState.errors[name];
  const errorMessage = typeof error?.message === "string" ? error.message : undefined;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <Label htmlFor={name}>
          {label}
          {required && <span className="text-destructive"> *</span>}
        </Label>
        {tooltip && (
          <Tooltip>
            <TooltipTrigger type="button" className="outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-full">
              <Info className="h-3.5 w-3.5 text-muted-foreground" />
            </TooltipTrigger>
            <TooltipContent>{tooltip}</TooltipContent>
          </Tooltip>
        )}
      </div>
      {children}
      {errorMessage ? (
        <p className="text-sm text-destructive">{errorMessage}</p>
      ) : description ? (
        <p className="text-sm text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}
