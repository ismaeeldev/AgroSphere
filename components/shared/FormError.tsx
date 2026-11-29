import { AlertCircleIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export function FormError({
  message,
  id,
  className,
}: {
  message?: string | null
  id?: string
  className?: string
}) {
  if (!message) return null
  return (
    <p id={id} role="alert" className={cn("flex items-start gap-1.5 text-xs text-destructive", className)}>
      <AlertCircleIcon className="mt-px size-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  )
}
