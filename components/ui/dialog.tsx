"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { XIcon } from "lucide-react"
import { cn } from "@/lib/utils"

// This project's first non-destructive, general-purpose Dialog (AlertDialog is reserved for
// destructive-confirmation flows per its own naming — a Reject flow requiring a TYPED reason
// needs a real form inside the dialog body, which AlertDialog's fixed Action/Cancel footer
// shape doesn't naturally accommodate). Same @base-ui/react wrapping convention as
// alert-dialog.tsx/sheet.tsx.
function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/30 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

// Keeps Tab / Shift+Tab inside the popup. The primitive's own focus guards let focus escape to the
// page behind in this stack (reproduced in a real browser), so wrap explicitly at the edges.
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function trapTab(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab" || e.defaultPrevented) return
  const root = e.currentTarget
  // Browsers expose only ONE tab stop per radio group (the checked one, else the first), so the
  // wrap edges must be computed from the same set or Shift+Tab/Tab skips past them.
  const items = Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter((el) => {
    if (el.offsetParent === null && el !== document.activeElement) return false
    if (el instanceof HTMLInputElement && el.type === "radio" && el.name) {
      const group = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[type="radio"]:not([disabled])')
      ).filter((r) => r.name === el.name && r.form === el.form)
      const stop = group.find((r) => r.checked) ?? group[0]
      return el === stop
    }
    return true
  })
  if (items.length === 0) {
    e.preventDefault()
    root.focus()
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (e.shiftKey && (active === first || active === root || !root.contains(active))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (active === last || !root.contains(active))) {
    e.preventDefault()
    first.focus()
  }
}

function DialogContent({ className, children, onKeyDown, ...props }: DialogPrimitive.Popup.Props) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          // Module 6.1 UI audit fix: `w-full` with no horizontal inset previously let this dialog
          // span edge-to-edge at narrow viewports (confirmed at 390px — content touched both
          // screen edges with zero gutter). `w-[calc(100%-2rem)]` reserves a 16px gutter on each
          // side at any width below max-w-md, matching this app's documented 16px mobile side-
          // gutter convention; `sm:w-full` lets max-w-md take over once there's room to spare.
          "fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border bg-card p-6 shadow-md outline-none duration-150 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 max-h-[calc(100vh-2rem)] overflow-y-auto",
          className
        )}
        {...props}
        onKeyDown={(e) => {
          ;(onKeyDown as ((e: React.KeyboardEvent<HTMLDivElement>) => void) | undefined)?.(e)
          trapTab(e)
        }}
      >
        {children}
        <DialogPrimitive.Close
          data-slot="dialog-close-icon"
          className="absolute top-4 right-4 rounded-sm opacity-70 outline-none transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
        >
          <XIcon className="size-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-header" className={cn("flex flex-col gap-1.5", className)} {...props} />
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-base font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
