"use client";

import { useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { warmMiniCart } from "./mini-cart-warm";
import { cn } from "@/lib/utils";

// SF-C mini-cart trigger. Only this button ships with the page; the drawer (Base UI dialog, cart server actions, rows) is a separate chunk fetched on the
// first intent (pointer / focus / click) so it costs nothing at hydration. Focus returns to this button when the drawer closes.
const MiniCartPanel = dynamic(() => import("./MiniCartPanel").then((m) => m.MiniCartPanel), { ssr: false });
const preload = () => {
  void import("./MiniCartPanel");
  warmMiniCart();
};

export function MiniCartSheet({ cartCount, trigger, triggerClassName, triggerLabel }: { cartCount: number; trigger: ReactNode; triggerClassName: string; triggerLabel: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={() => setOpen(true)}
        className={cn(triggerClassName, "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2")}
      >
        {trigger}
      </button>
      {open && (
        <MiniCartPanel
          cartCount={cartCount}
          onClose={() => {
            setOpen(false);
            requestAnimationFrame(() => ref.current?.focus());
          }}
        />
      )}
    </>
  );
}
