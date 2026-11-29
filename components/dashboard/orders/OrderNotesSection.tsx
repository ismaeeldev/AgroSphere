"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ORDER_NOTE_MAX_LENGTH, ORDER_NOTE_COUNTER_THRESHOLD } from "@/lib/orders/notes";
import { OrderConfirmDialog } from "./OrderConfirmDialog";

export interface OrderNoteView {
  id: string;
  body: string;
  authorNameSnapshot: string;
  createdAt: string;
  editedAt: string | null;
  canModify: boolean;
}

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const timestampFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

// Network failures (fetch TypeError) show the specific fallback, never "Failed to fetch".
const errorMessage = apiErrorMessage;

function CharCounter({ length }: { length: number }) {
  // Shown only once within ORDER_NOTE_COUNTER_THRESHOLD characters of the cap (UI Reference).
  if (length < ORDER_NOTE_MAX_LENGTH - ORDER_NOTE_COUNTER_THRESHOLD) return null;
  const over = length > ORDER_NOTE_MAX_LENGTH;
  return (
    <span className={cn("text-xs tabular-nums", over ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
      {length}/{ORDER_NOTE_MAX_LENGTH}
    </span>
  );
}

export function OrderNotesSection({
  orderId,
  notes,
  onNotesChange,
}: {
  orderId: string;
  notes: OrderNoteView[];
  onNotesChange: (notes: OrderNoteView[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Unsaved-changes guard: warn before the tab closes/reloads while a note is being typed or edited.
  const dirty = draft.trim().length > 0 || editingId !== null;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const draftTrimmed = draft.trim();
  const draftInvalid = draftTrimmed.length === 0 || draft.length > ORDER_NOTE_MAX_LENGTH;

  async function addNote() {
    if (draftInvalid || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: draftTrimmed }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      onNotesChange([body.note, ...notes]);
      setDraft("");
      toast.success("Note added.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the note — check your connection and try again."));
    } finally {
      setSaving(false);
    }
  }

  async function saveEdit(noteId: string) {
    const trimmed = editDraft.trim();
    if (trimmed.length === 0 || editDraft.length > ORDER_NOTE_MAX_LENGTH || editSaving) return;
    setEditSaving(true);
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: trimmed }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      onNotesChange(notes.map((n) => (n.id === noteId ? body.note : n)));
      setEditingId(null);
      toast.success("Note updated.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the note — check your connection and try again."));
    } finally {
      setEditSaving(false);
    }
  }

  const deletingRef = useRef(false);
  async function deleteNote(noteId: string) {
    if (deletingRef.current) return; // double-confirm guard: one DELETE at a time
    deletingRef.current = true;
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/notes/${noteId}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      onNotesChange(notes.filter((n) => n.id !== noteId));
      toast.success("Note deleted.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not delete the note."));
    } finally {
      deletingRef.current = false;
    }
  }

  return (
    <section aria-labelledby="order-notes-heading" className="flex flex-col gap-4">
      <h2 id="order-notes-heading" className="text-base font-semibold">
        Internal notes
      </h2>

      <div className="flex flex-col gap-2">
        <Label htmlFor="new-order-note" className="sr-only">
          Add an internal note
        </Label>
        <Textarea
          id="new-order-note"
          placeholder="Add a note for your team — customers never see these."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          className={FOCUS_RING}
        />
        <div className="flex items-center justify-between gap-2">
          <CharCounter length={draft.length} />
          <Button size="sm" onClick={() => void addNote()} disabled={saving || draftInvalid} className={cn("ml-auto min-w-24", FOCUS_RING)}>
            {saving ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Saving…</> : "Add note"}
          </Button>
        </div>
      </div>

      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No internal notes yet</p>
      ) : (
        <ol className="flex flex-col divide-y rounded-lg border">
          {notes.map((note) => (
            <li key={note.id} className="flex flex-col gap-2 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm">
                  <span className="font-medium">{note.authorNameSnapshot}</span>{" "}
                  <time dateTime={note.createdAt} className="text-xs text-muted-foreground">
                    {timestampFormatter.format(new Date(note.createdAt))}
                    {note.editedAt ? " · edited" : ""}
                  </time>
                </p>
                {note.canModify && editingId !== note.id && (
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      className={cn("inline-flex min-h-11 items-center rounded-sm px-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline md:min-h-0", FOCUS_RING)}
                      onClick={() => {
                        setEditingId(note.id);
                        setEditDraft(note.body);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className={cn("inline-flex min-h-11 items-center rounded-sm px-1 text-destructive underline-offset-4 hover:underline md:min-h-0", FOCUS_RING)}
                      onClick={() => setDeleteId(note.id)}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
              {editingId === note.id ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`edit-note-${note.id}`} className="sr-only">
                    Edit note
                  </Label>
                  <Textarea
                    id={`edit-note-${note.id}`}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    rows={3}
                    className={FOCUS_RING}
                  />
                  <div className="flex items-center gap-2">
                    <CharCounter length={editDraft.length} />
                    <div className="ml-auto flex gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditingId(null)} disabled={editSaving} className={FOCUS_RING}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void saveEdit(note.id)}
                        disabled={editSaving || editDraft.trim().length === 0 || editDraft.length > ORDER_NOTE_MAX_LENGTH}
                        className={cn("min-w-16", FOCUS_RING)}
                      >
                        {editSaving ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Saving…</> : "Save"}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                // Plain text only — rendered as a text node, never as HTML/Markdown.
                <p className="whitespace-pre-wrap break-words text-sm">{note.body}</p>
              )}
            </li>
          ))}
        </ol>
      )}

      <OrderConfirmDialog
        open={deleteId !== null}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete this note?"
        description="The note will be permanently removed for everyone on your team."
        confirmLabel="Delete note"
        destructive
        onConfirm={() => {
          const id = deleteId;
          setDeleteId(null);
          if (id) void deleteNote(id);
        }}
      />
    </section>
  );
}
