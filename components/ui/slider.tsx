"use client"

import * as React from "react"
import { Slider as SliderPrimitive } from "@base-ui/react/slider"

import { cn } from "@/lib/utils"

// shadcn-style Slider on the Base UI primitive the rest of components/ui is built on (Base UI
// ships its own Slider; no new dependency). Single-thumb only. The thumb's hidden range input
// carries the keyboard behaviour (arrows, Home/End, PageUp/PageDown) and the aria-label.
function Slider({
  className,
  "aria-label": ariaLabel,
  ...props
}: Omit<SliderPrimitive.Root.Props<number>, "children"> & { "aria-label"?: string }) {
  return (
    <SliderPrimitive.Root data-slot="slider" className={cn("w-full", className)} {...props}>
      <SliderPrimitive.Control className="flex h-6 w-full touch-none items-center select-none data-disabled:opacity-50">
        <SliderPrimitive.Track className="relative h-1.5 w-full rounded-full bg-muted select-none">
          <SliderPrimitive.Indicator className="rounded-full bg-primary select-none" />
          <SliderPrimitive.Thumb
            aria-label={ariaLabel}
            className="size-4 rounded-full border border-primary bg-background shadow-sm outline-none transition-shadow select-none hover:ring-4 hover:ring-ring/30 has-focus-visible:ring-4 has-focus-visible:ring-ring/50 data-dragging:ring-4 data-dragging:ring-ring/50"
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
