import { BadgeCheck, BookOpen, CircleHelp, Heading, HeartHandshake, Images, Layers, LayoutGrid, LayoutPanelLeft, LayoutTemplate, Mail, MapPin, Megaphone, Flag, Minus, PanelTop, MessageSquareQuote, MessagesSquare, Phone, Play, Quote, ShieldCheck, ShoppingBag, ShoppingCart, Sprout, Square, Target, Text, Type, Users, type LucideIcon } from "lucide-react";
import { blockIconName } from "@/lib/editor/block-icons";
import { cn } from "@/lib/utils";

// UI polish 2: one icon per block type, resolved from the registry's lucide icon NAME (the registry stays the single source of truth; unknown names fall
// back to Layers). Static map so only these icons are bundled.
const ICONS: Record<string, LucideIcon> = {
  "layout-template": LayoutTemplate, "badge-check": BadgeCheck, sprout: Sprout, "message-square-quote": MessageSquareQuote, "messages-square": MessagesSquare, mail: Mail, phone: Phone,
  "book-open": BookOpen, target: Target, "heart-handshake": HeartHandshake, users: Users, "shield-check": ShieldCheck, megaphone: Megaphone, heading: Heading, "shopping-cart": ShoppingCart,
  square: Square, type: Type, text: Text, "layout-panel-left": LayoutPanelLeft, images: Images, "circle-help": CircleHelp, "layout-grid": LayoutGrid, quote: Quote, play: Play,
  "shopping-bag": ShoppingBag, "map-pin": MapPin, minus: Minus, flag: Flag, "panel-top": PanelTop,
};

export function blockIconFor(type: string): LucideIcon {
  return ICONS[blockIconName(type)] ?? Layers;
}

/** A small rounded tile with the block type's icon. Decorative (the name is always shown beside it). */
export function BlockIcon({ type, className, iconClassName }: { type: string; className?: string; iconClassName?: string }) {
  const Icon = ICONS[blockIconName(type)] ?? Layers;
  return (
    <span aria-hidden="true" className={cn("grid size-6 shrink-0 place-items-center rounded-md bg-[var(--ed-accent-soft)] text-primary-ink", className)}>
      <Icon className={cn("size-3.5", iconClassName)} />
    </span>
  );
}
