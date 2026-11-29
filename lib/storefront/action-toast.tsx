import { Bell, Heart, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";

// Storefront action feedback, one vocabulary: a loading toast the moment the shopper acts, which then BECOMES the result in place
// (same toast id), with an icon that says what happened. Result toasts are "success" (a finished action is success, not "info");
// "info" stays for things the shopper only needs to know, "warning" for limits, "error" for failures.
const ICONS = {
  cart: <ShoppingCart className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
  removed: <Trash2 className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
  heart: <Heart className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
  heartOff: <Heart className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
  bell: <Bell className="size-[22px]" strokeWidth={2.1} aria-hidden="true" />,
} as const;

export type ActionIcon = keyof typeof ICONS;

export const actionLoading = (message: string): string | number => toast.loading(message);
export const actionSuccess = (message: string, icon: ActionIcon, id?: string | number) => toast.success(message, { id, duration: TOAST_DURATION.success, icon: ICONS[icon] });
export const actionWarning = (message: string, id?: string | number) => toast.warning(message, { id, duration: TOAST_DURATION.info });
export const actionError = (message: string, id?: string | number) => toast.error(message, { id, duration: TOAST_DURATION.error });
