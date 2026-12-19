// Module 17.4: the DOM side of inline text editing, owned by the canvas bridge (lib/cms/editor-bridge-core.ts creates it). Edit mode only.
//
// Safety model:
//  - TEXT ONLY. The field element's children are swapped for ONE text node while editing; every write is `Text.data = string` (never innerHTML / eval /
//    insertAdjacentHTML / document.write; tests/module17-editor/fr-m17-editor-inline.test.mts greps for them). Pasted / dropped / inserted content is read as text/plain only.
//  - Every insertion goes through the pure pipeline (editor-inline-text.ts): sanitise, newline rule per field kind, code-point limit.
//  - IME: nothing is committed or previewed mid-composition; Enter / Esc keydowns with isComposing (or keyCode 229) belong to the IME.
//  - Cancel / commit restore the ORIGINAL child nodes (the ones React owns) and remove every attribute this module added, so the page's DOM matches React state
//    and no stale contentEditable is left behind. A committed single-text field shows the new text at once; richer fields wait for the editor's refresh.
//  - Locked regions, non-text kinds (icon / image) and read-only mode are never editable.
import { t } from "../editor/strings";
import { insertLink, toggleFormat } from "./editor-inline-markdown";
import { InlineSession, applyInsert, counterState, cpLength, finalizeValue, inlineRulesFor, sanitizeText, truncateCp, type InlineRules, type SessionEnd } from "./editor-inline-text";

const FIELD_SEL = "[data-cms-field]";
const BLOCK_SEL = "[data-cms-block]";
const LOCKED_SEL = "[data-cms-locked]";
const TEXT_EDIT_MIN_MS = 100; // live preview <= 10 messages/s per field (flood budget is 70/s)

export interface InlineDeps {
  win: Window & typeof globalThis;
  send: (type: "text-edit" | "edit-commit" | "edit-start" | "edit-cancel", payload: unknown) => void;
  getSelection: () => { sectionKey: string; field?: string } | null;
  /** Called after an edit ends (the bridge flushes a refresh it deferred and re-measures). */
  onEnd: () => void;
}

export interface InlineEditor {
  isEditing(): boolean;
  /** Start editing the text field containing `target` (double-click). */
  startFrom(target: EventTarget | null): boolean;
  /** Start editing the selected field (Enter on the canvas). */
  startSelected(): boolean;
  setReadonly(v: boolean): void;
  /** 17.4 (B2): Markdown toolbar: bold / italic / link around the current selection of the field being edited (markdown fields only). Returns false when refused. */
  markdown(format: "bold" | "italic" | "link", href?: string): boolean;
  /** Optimistic text from the editor (undo / redo / inspector typing). Plain text only; skipped while editing and for rich fields. */
  applyPatch(sectionKey: string, field: string, value: string): void;
  cancel(): void;
  stop(): void;
}

function supportsPlaintextOnly(win: Window): boolean {
  try {
    const d = win.document.createElement("div");
    d.contentEditable = "plaintext-only";
    return d.contentEditable === "plaintext-only";
  } catch {
    return false;
  }
}

export function createInlineEditor(deps: InlineDeps): InlineEditor {
  const { win } = deps;
  const doc = win.document;
  const plaintextOnly = supportsPlaintextOnly(win);
  let readonly = false;
  let active: ActiveEdit | null = null;

  interface ActiveEdit {
    el: HTMLElement;
    sectionKey: string;
    field: string;
    session: InlineSession;
    rules: InlineRules;
    textNode: Text;
    markdown: boolean;
    saved: Node[];
    attrs: Record<string, string | null>;
    badge: HTMLElement | null;
    badgeTimer: number | null;
    timer: number | null;
    lastSent: string | null;
    dispose: () => void;
  }

  function locate(target: EventTarget | null): { el: HTMLElement; sectionKey: string; field: string; rules: InlineRules } | null {
    if (readonly || !(target instanceof win.Element)) return null;
    if (target.closest(LOCKED_SEL)) return null;
    const el = target.closest<HTMLElement>(FIELD_SEL);
    if (!el) return null;
    const block = el.closest<HTMLElement>(BLOCK_SEL);
    const sectionKey = block?.getAttribute("data-cms-section");
    const field = el.getAttribute("data-cms-field");
    if (!sectionKey || !field) return null;
    const rules = inlineRulesFor(el.getAttribute("data-cms-kind"), el.getAttribute("data-cms-max"));
    return rules ? { el, sectionKey, field, rules } : null;
  }

  function offsets(a: ActiveEdit): { start: number; end: number } {
    const text = a.textNode.data;
    const sel = win.getSelection();
    if (!sel || sel.rangeCount === 0) return { start: text.length, end: text.length };
    try {
      const r = sel.getRangeAt(0);
      if (!a.el.contains(r.startContainer) || !a.el.contains(r.endContainer)) return { start: text.length, end: text.length };
      const pre = doc.createRange();
      pre.selectNodeContents(a.el);
      pre.setEnd(r.startContainer, r.startOffset);
      const start = pre.toString().length;
      return { start, end: start + r.toString().length };
    } catch {
      return { start: text.length, end: text.length };
    }
  }

  function setCaret(a: ActiveEdit, pos: number) {
    try {
      const sel = win.getSelection();
      if (!sel) return;
      const r = doc.createRange();
      r.setStart(a.textNode, Math.max(0, Math.min(pos, a.textNode.data.length)));
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    } catch {
      /* caret placement is best effort */
    }
  }

  // ---- counter badge (a small box under the field; inside the canvas document, created with createElement + CSSOM only) ------------------------
  function showBadge(a: ActiveEdit, text: string, tone: "near" | "limit") {
    if (!a.badge) {
      const b = doc.createElement("div");
      b.setAttribute("data-cms-overlay", "");
      b.setAttribute("aria-hidden", "true");
      const s = b.style;
      s.position = "absolute";
      s.zIndex = "2147483000";
      s.pointerEvents = "none";
      s.padding = "2px 8px";
      s.borderRadius = "9999px";
      s.font = "600 12px/18px system-ui, sans-serif";
      s.whiteSpace = "nowrap";
      s.color = "#fff";
      doc.body.appendChild(b);
      a.badge = b;
    }
    const r = a.el.getBoundingClientRect();
    const s = a.badge.style;
    s.background = tone === "limit" ? "#b91c1c" : "#92400e";
    s.top = `${Math.round(r.bottom + win.scrollY + 4)}px`;
    s.left = `${Math.round(Math.max(0, r.left + win.scrollX))}px`;
    a.badge.textContent = text;
  }
  function hideBadge(a: ActiveEdit) {
    if (a.badgeTimer) win.clearTimeout(a.badgeTimer);
    a.badgeTimer = null;
    a.badge?.remove();
    a.badge = null;
  }
  function updateCounter(a: ActiveEdit) {
    const c = counterState(a.textNode.data, a.rules.max);
    if (c.level === "ok") hideBadge(a);
    else showBadge(a, c.level === "limit" ? t("inline.limit") : t("inline.left", { n: c.left }), c.level);
  }
  function flashTrimmed(a: ActiveEdit) {
    showBadge(a, t("inline.trimmed", { n: a.rules.max }), "limit");
    if (a.badgeTimer) win.clearTimeout(a.badgeTimer);
    a.badgeTimer = win.setTimeout(() => active === a && updateCounter(a), 2500);
  }

  // ---- live preview (throttled) -----------------------------------------------------------------------------------------------------------------
  function emitPreview(a: ActiveEdit, immediate = false) {
    if (a.session.composingNow) return; // never preview half-composed text
    const send = () => {
      a.timer = null;
      const v = a.textNode.data;
      if (v === a.lastSent) return;
      a.lastSent = v;
      deps.send("text-edit", { sectionKey: a.sectionKey, field: a.field, value: v });
    };
    if (immediate) {
      if (a.timer) win.clearTimeout(a.timer);
      send();
    } else if (!a.timer) a.timer = win.setTimeout(send, TEXT_EDIT_MIN_MS);
  }

  function setText(a: ActiveEdit, value: string, caret: number) {
    a.textNode.data = value;
    a.session.input(value);
    setCaret(a, caret);
    updateCounter(a);
    emitPreview(a);
  }

  function insert(a: ActiveEdit, raw: string) {
    if (a.session.composingNow) return;
    const { start, end } = offsets(a);
    const r = applyInsert(a.textNode.data, start, end, raw, a.rules);
    if (r.value !== a.textNode.data) setText(a, r.value, r.caret);
    if (r.trimmed) flashTrimmed(a);
  }

  /** Browsers may have touched the DOM (spellcheck, fallback modes): collapse back to one text node holding sanitised, limited text. */
  function normalise(a: ActiveEdit) {
    const raw = a.el.textContent ?? "";
    const clean = truncateCp(sanitizeText(raw, a.rules), a.rules.max);
    if (a.el.childNodes.length !== 1 || a.el.firstChild !== a.textNode) {
      a.el.replaceChildren(a.textNode);
    }
    if (a.textNode.data !== clean) a.textNode.data = clean;
    if (clean !== raw && cpLength(raw) > a.rules.max) flashTrimmed(a);
  }

  // ---- lifecycle ------------------------------------------------------------------------------------------------------------------------------
  function begin(loc: { el: HTMLElement; sectionKey: string; field: string; rules: InlineRules }): boolean {
    if (active) {
      if (active.el === loc.el) return true;
      finish(active, "commit");
    }
    const { el, sectionKey, field, rules } = loc;
    const original = el.textContent ?? "";
    const saved = Array.from(el.childNodes);
    const textNode = doc.createTextNode(original);
    el.replaceChildren(textNode);
    const attrs: Record<string, string | null> = {};
    for (const n of ["contenteditable", "spellcheck", "tabindex", "role", "aria-multiline", "aria-label", "data-cms-editing"]) attrs[n] = el.getAttribute(n);
    el.setAttribute("contenteditable", plaintextOnly ? "plaintext-only" : "true");
    el.setAttribute("spellcheck", "true");
    el.setAttribute("role", "textbox");
    el.setAttribute("data-cms-editing", "");
    if (rules.multiline) el.setAttribute("aria-multiline", "true");
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    if (rules.multiline && win.getComputedStyle(el).whiteSpace === "normal") el.style.whiteSpace = "pre-wrap";

    const a: ActiveEdit = { el, sectionKey, field, session: new InlineSession(original, rules), rules, textNode, markdown: el.getAttribute("data-cms-kind") === "markdown", saved, attrs, badge: null, badgeTimer: null, timer: null, lastSent: original, dispose: () => {} };
    active = a;

    const onBeforeInput = (e: Event) => {
      const ie = e as InputEvent;
      if (ie.isComposing || a.session.composingNow) return; // the IME owns the text until compositionend
      const type = ie.inputType || "";
      if (type === "historyUndo" || type === "historyRedo") return void e.preventDefault(); // the editor owns undo / redo
      if (type.startsWith("delete") || type === "") return; // deleting can never exceed a limit; `input` re-syncs
      e.preventDefault(); // every insertion goes through the pure pipeline
      let text = ie.data ?? "";
      if (type === "insertParagraph" || type === "insertLineBreak") text = a.rules.multiline ? "\n" : "";
      else if (type === "insertFromPaste" || type === "insertFromDrop" || type === "insertFromYank") text = ie.dataTransfer?.getData("text/plain") ?? "";
      else if (type === "insertReplacementText") text = ie.dataTransfer?.getData("text/plain") ?? ie.data ?? "";
      if (text) insert(a, text);
    };
    const onPaste = (e: Event) => {
      e.preventDefault(); // never let the browser insert HTML
      const text = (e as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
      if (text) insert(a, text);
    };
    const onDrop = (e: Event) => {
      e.preventDefault();
      const text = (e as DragEvent).dataTransfer?.getData("text/plain") ?? "";
      if (text) insert(a, text);
    };
    const onInput = () => {
      if (a.session.composingNow) return;
      normalise(a);
      a.session.input(a.textNode.data);
      updateCounter(a);
      emitPreview(a);
    };
    const onCompStart = () => a.session.compositionStart();
    const onCompEnd = () => {
      const end = a.session.compositionEnd(a.el.textContent ?? "");
      normalise(a);
      a.session.input(a.textNode.data);
      updateCounter(a);
      emitPreview(a, true);
      if (end && end.kind === "commit") finish(a, "commit", end);
    };
    const onKey = (e: Event) => {
      const k = e as KeyboardEvent;
      if (k.isComposing || k.keyCode === 229) return; // IME confirm / cancel keys
      if (k.key === "Escape") {
        k.preventDefault();
        k.stopPropagation();
        finish(a, "cancel");
      } else if (k.key === "Enter" && (!a.rules.multiline || k.ctrlKey || k.metaKey)) {
        k.preventDefault();
        k.stopPropagation();
        finish(a, "commit");
      } else if (k.key === "Tab") {
        finish(a, "commit"); // focus moves on naturally
      } else if (k.key.length === 1 || k.key === "Enter" || k.key === "Backspace" || k.key === "Delete") {
        k.stopPropagation(); // typing never reaches storefront shortcuts
      }
    };
    const onBlur = () => finish(a, "commit");
    const onClickInside = (e: Event) => e.stopPropagation();

    const L: [string, (e: Event) => void][] = [
      ["beforeinput", onBeforeInput], ["paste", onPaste], ["drop", onDrop], ["input", onInput], ["compositionstart", onCompStart], ["compositionend", onCompEnd],
      ["keydown", onKey], ["blur", onBlur], ["dragover", (e) => e.preventDefault()], ["pointerdown", onClickInside],
    ];
    for (const [n, f] of L) el.addEventListener(n, f);
    a.dispose = () => { for (const [n, f] of L) el.removeEventListener(n, f); };

    try {
      el.focus({ preventScroll: false });
    } catch {
      /* focus failure leaves the element editable by click */
    }
    setCaret(a, textNode.data.length);
    deps.send("edit-start", { sectionKey, field, max: rules.max });
    updateCounter(a);
    return true;
  }

  function finish(a: ActiveEdit, how: "commit" | "cancel", pre?: SessionEnd) {
    if (active !== a) return;
    let result: SessionEnd = pre ?? (how === "cancel" ? a.session.cancel() : a.session.commit());
    if (result.kind === "defer") return; // composition in progress: compositionend will commit
    // Normalise one last time so a value that never fired `input` (fallback browsers) is still cleaned.
    if (result.kind === "commit") {
      const clean = finalizeValue(a.textNode.data, a.rules);
      result = { kind: "commit", value: clean, changed: clean !== a.session.original };
    }
    active = null;
    a.dispose();
    if (a.timer) win.clearTimeout(a.timer);
    hideBadge(a);
    // Restore the page's own DOM (the nodes React owns) and every attribute we touched.
    a.el.replaceChildren(...a.saved);
    for (const [n, v] of Object.entries(a.attrs)) {
      if (v === null) a.el.removeAttribute(n);
      else a.el.setAttribute(n, v);
    }
    a.el.style.removeProperty("white-space");
    if (!a.el.getAttribute("style")) a.el.removeAttribute("style");
    const only = a.saved.length === 1 && a.saved[0].nodeType === 3 ? (a.saved[0] as Text) : a.saved.length === 0 ? null : undefined;
    if (result.kind === "commit" && result.changed) {
      if (only) only.data = result.value; // shows the new text at once; the editor's refresh later re-renders from React state
      else if (only === null) a.el.appendChild(doc.createTextNode(result.value));
      deps.send("edit-commit", { sectionKey: a.sectionKey, field: a.field, value: result.value });
    } else {
      deps.send("edit-cancel", { sectionKey: a.sectionKey, field: a.field });
    }
    try {
      a.el.blur();
    } catch {
      /* ignore */
    }
    deps.onEnd();
  }

  return {
    isEditing: () => active !== null,
    startFrom(target) {
      const loc = locate(target);
      return loc ? begin(loc) : false;
    },
    startSelected() {
      const sel = deps.getSelection();
      if (!sel?.field || readonly) return false;
      const blocks = Array.from(doc.querySelectorAll<HTMLElement>(BLOCK_SEL));
      const block = blocks.find((b) => b.getAttribute("data-cms-section") === sel.sectionKey);
      const el = block ? Array.from(block.querySelectorAll<HTMLElement>(FIELD_SEL)).find((f) => f.getAttribute("data-cms-field") === sel.field) : undefined;
      const loc = el ? locate(el) : null;
      return loc ? begin(loc) : false;
    },
    setReadonly(v) {
      readonly = v;
      if (v && active) finish(active, "cancel");
    },
    applyPatch(sectionKey, field, value) {
      if (active || /^list:/.test(field)) return;
      const block = Array.from(doc.querySelectorAll<HTMLElement>(BLOCK_SEL)).find((b) => b.getAttribute("data-cms-section") === sectionKey);
      const el = block ? Array.from(block.querySelectorAll<HTMLElement>(FIELD_SEL)).find((f) => f.getAttribute("data-cms-field") === field) : undefined;
      if (!el) return;
      const rules = inlineRulesFor(el.getAttribute("data-cms-kind"), el.getAttribute("data-cms-max"));
      if (!rules || el.closest(LOCKED_SEL)) return;
      const kids = Array.from(el.childNodes);
      if (kids.length === 1 && kids[0].nodeType === 3) (kids[0] as Text).data = finalizeValue(value, rules);
    },
    markdown(format, href) {
      const a = active;
      if (!a || !a.markdown || a.session.composingNow) return false;
      if (format === "link" && !href) {
        finish(a, "commit"); // the editor opens its link picker; the edit is saved first
        return true;
      }
      const { start, end } = offsets(a);
      const v = a.textNode.data;
      const r = format === "link" ? (href ? insertLink(v, start, end, href, a.rules.max) : null) : toggleFormat(v, start, end, format, a.rules.max);
      if (!r) {
        showBadge(a, t("md.refused"), "limit");
        return false;
      }
      setText(a, r.value, r.end);
      try {
        const sel = win.getSelection();
        const range = doc.createRange();
        range.setStart(a.textNode, Math.min(r.start, a.textNode.data.length));
        range.setEnd(a.textNode, Math.min(r.end, a.textNode.data.length));
        sel?.removeAllRanges();
        sel?.addRange(range);
      } catch {
        /* selection restore is best effort */
      }
      return true;
    },
    cancel() {
      if (active) finish(active, "cancel");
    },
    stop() {
      if (active) finish(active, "cancel");
    },
  };
}
