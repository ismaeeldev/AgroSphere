import { toast } from "@/lib/toast";

/** Success toast with an Undo action that stays up 8s (long enough to reach by keyboard). `undo` returns an error message
 *  or null; a failed undo is reported, never silently dropped. Use only for reversible actions (restore, reactivate, unpublish). */
export function toastWithUndo(message: string, undo: () => Promise<string | null>) {
  toast.success(message, {
    duration: 8000,
    action: {
      label: "Undo",
      onClick: () => {
        void undo().then((err) => (err ? toast.error(err) : toast.success("Undone")));
      },
    },
  });
}
