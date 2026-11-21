"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { ChatPanel } from "./ChatPanel";
import { cn } from "@/lib/utils";

// Module 11.2 - the floating storefront widget (relocated from components/ui/ChatbotFAB.tsx: same
// chatbot_icon.png mark, now a button that opens the real panel instead of linking to /chatbot).
// It is mounted by the Storefront layout ONLY when Tenant.chatbotEnabled AND the Business plan both hold
// (server-side), so this component's code and markup never reach a tenant that should not have it.
//
// Auto-open contract (Module 4.3 "Try it in the demo"): ?openChat=true opens the panel on first render.
// That only expands the panel - the disclaimer overlay inside ChatPanel still gates the input.
//
// Mobile: below md the open panel is a full-screen overlay (fixed inset-0); pages reserve space under the
// closed button with the existing .pb-chatbot-safe utility.
export function ChatWidget({ assistantName }: { assistantName?: string | null }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(() => params.get("openChat") === "true");
  const [everOpened, setEverOpened] = useState(open);
  const mounted = everOpened || open;
  const fabRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open && wasOpen.current) fabRef.current?.focus();
    // D-009: the panel is before the launcher in DOM order, so without moving focus in, Tab from the launcher walks away from the chat.
    if (open && !wasOpen.current) panelRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (pathname === "/chatbot") return null;
  const label = assistantName?.trim() || "AI crop assistant";

  return (
    <>
      {/* Panel stays mounted once opened so the conversation survives close/re-open. */}
      {mounted && (
        <div
          ref={panelRef}
          tabIndex={-1}
          role="dialog"
          aria-label={`${label} chat`}
          hidden={!open}
          className={cn(
            "fixed z-[60] outline-none inset-0 overflow-hidden bg-card shadow-2xl",
            "md:inset-auto md:bottom-24 md:right-6 md:h-[32rem] md:w-96 md:rounded-2xl md:border md:border-border",
          )}
        >
          <ChatPanel assistantName={assistantName} onClose={() => setOpen(false)} />
        </div>
      )}
      <button
        ref={fabRef}
        type="button"
        onClick={() => {
          setEverOpened(true);
          setOpen((o) => !o);
        }}
        aria-label={open ? "Close chat" : `Open ${label} chat`}
        aria-expanded={open}
        className={cn(
          "fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] right-4 z-50 flex size-12 md:bottom-6 md:right-6 md:size-14 items-center justify-center rounded-full bg-card shadow-lg ring-1 ring-border outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:hover:scale-100",
          open && "max-md:hidden",
        )}
      >
        <Image src="/images/chatbot_icon.png" alt="" width={56} height={56} className="relative size-full rounded-full object-contain" />
      </button>
    </>
  );
}
