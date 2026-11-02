"use client";

import { createElement, useState } from "react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CATEGORY_ICON_NAME_LIST } from "@/lib/category-icons";
import { getCategoryIconComponent } from "./category-icon-map";

interface CategoryIconPickerProps {
  value: string | null;
  onChange: (icon: string) => void;
  /** Noun used in the group's accessible name (default "category"); Module 9.3 passes "crop". */
  label?: string;
}

// Module 6.3 — Popover-triggered grid of curated lucide icons, per the UI Reference. Each button
// is h-10 w-10, selected state bg-secondary/20 ring-2 ring-secondary. The grid is a plain list of
// real <button> elements in DOM order, so Tab/Shift+Tab (and Enter/Space to select) work with zero
// extra keyboard-handling code — Pass IV item 15's "operable via keyboard, not mouse-only"
// requirement is satisfied by this being native interactive markup, not custom click-only divs.
export function CategoryIconPicker({ value, onChange, label = "category" }: CategoryIconPickerProps) {
  const [open, setOpen] = useState(false);
  // Rendered via createElement, not a JSX tag bound to a locally-derived variable — the icon
  // component varies per-render based on `value`, and the react-hooks/static-components lint
  // rule flags a capitalized-variable-as-JSX-tag pattern here as "creating a component during
  // render" even though this is a lookup, not an actual new component definition.
  const selectedIconElement = createElement(getCategoryIconComponent(value), { className: "h-5 w-5" });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="flex h-10 w-10 items-center justify-center p-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          />
        }
      >
        {selectedIconElement}
        <span className="sr-only">Choose an icon</span>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)]">
        <div
          role="group"
          aria-label={`Choose a ${label} icon`}
          className="grid grid-cols-6 gap-1 max-h-64 overflow-y-auto"
        >
          {CATEGORY_ICON_NAME_LIST.map((name) => {
            const Icon = getCategoryIconComponent(name);
            const selected = value === name;
            return (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={selected}
                onClick={() => {
                  onChange(name);
                  setOpen(false);
                }}
                className={cn(
                  "flex h-10 w-10 max-md:size-11 items-center justify-center rounded-md border border-transparent hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  selected && "bg-secondary/20 ring-2 ring-secondary"
                )}
              >
                <Icon className="h-5 w-5" />
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
