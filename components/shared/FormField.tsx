import { cloneElement, isValidElement, type ReactElement } from "react";
import { get, useFormContext } from "react-hook-form";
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
  // react-hook-form's own path lookup: nested names such as "address.city" are not top-level keys of formState.errors.
  const error = get(formState.errors, name) as { message?: unknown } | undefined;
  const errorMessage = typeof error?.message === "string" ? error.message : undefined;

  const messageId = `${name}-message`;
  // Wire the label, validity and message to the control: a lone COMPONENT child (an Input/Select, not a wrapper <div>) without its own id gets id={name} (what <Label htmlFor> points at),
  // aria-invalid, and aria-describedby. Previously the label was not associated with the input unless every caller remembered an id.
  const control =
    isValidElement(children) && typeof children.type !== "string" && typeof children.type !== "symbol"
      ? cloneElement(children as ReactElement<Record<string, unknown>>, {
          id: (children.props as { id?: string }).id ?? name,
          "aria-invalid": errorMessage ? true : (children.props as { "aria-invalid"?: boolean })["aria-invalid"],
          "aria-describedby": errorMessage || description ? messageId : (children.props as { "aria-describedby"?: string })["aria-describedby"],
        })
      : children;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <Label htmlFor={name}>
          {label}
          {required && (
            <>
              <span className="text-destructive" aria-hidden="true"> *</span>
              <span className="sr-only"> (required)</span>
            </>
          )}
        </Label>
        {tooltip && (
          <Tooltip>
            <TooltipTrigger type="button" aria-label={`More information about ${label}`} className="inline-flex min-h-6 min-w-6 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:min-w-11">
              <Info className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>{tooltip}</TooltipContent>
          </Tooltip>
        )}
      </div>
      {control}
      {errorMessage ? (
        <p id={messageId} role="alert" className="text-sm text-destructive">{errorMessage}</p>
      ) : description ? (
        <p id={messageId} className="text-sm text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}
