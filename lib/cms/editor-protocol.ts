// Module 17 step 4 (17.3 "postMessage protocol", 17.17 sections 2.13 and 9.3): the typed, versioned, validated message set between the editor shell
// and the storefront canvas bridge. Pure (zod + the client-safe registry only): imported by BOTH sides, so it must never import server code.
//
// Rules enforced here for EVERY inbound message (either direction), because a same-origin script (e.g. stored XSS on a storefront page) can post to the editor:
//  - the payload must be plain JSON data (no class instances, getters, functions, cycles beyond a small depth, `__proto__` / `constructor` / `prototype` keys);
//  - total size <= 64 KB, per-type caps are tighter (rects <= 8 KB);
//  - envelope {v, id, type, payload} and every payload object are `.strict()` (unknown keys reject);
//  - section/block keys match ^[a-z0-9-]{1,64}$, field names come from the registry, list indexes are small integers, device/theme tokens are closed enums;
//  - tenant-supplied strings (`href`, `value`) are carried as DATA only and are never evaluated or inserted as HTML by either side.
// Each later sub-module APPENDS its messages to the two unions below (extensible discriminated unions) with their own tests.
import { z } from "zod";
import { PAGE_KEYS } from "./shared";
import { SECTION_INVENTORY, listBlockDefinitions } from "./blocks/registry";
import { GLOBAL_SECTION_SPECS } from "./nav-model";

/** Bump on any breaking change. The editor answers an unknown version with the "update required" state (426-style). */
export const PROTOCOL_VERSION = 1 as const;

export const MAX_MESSAGE_BYTES = 64 * 1024;
export const MAX_RECTS_BYTES = 8 * 1024; // 17.0: rects <= 4 KB for 30 blocks; the cap leaves headroom for 60 blocks + the selected field
export const MAX_TEXT_VALUE = 20_000;
export const MAX_HREF = 2048;
const MAX_NODES = 4000; // walk budget for the plain-data check (bounds work on hostile payloads before JSON.stringify)
const MAX_DEPTH = 6;

export const KEY_RE = /^[a-z0-9-]{1,64}$/;
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// zod's JIT probe calls `new Function`, which the nonce-based CSP (no unsafe-eval) blocks and REPORTS on every load of the editor / canvas.
// jitless parsing behaves identically and avoids the blocked probe (same fix as lib/checkout/shared.ts).
z.config({ jitless: true });

// ---- registry-derived closed sets -------------------------------------------------------------------------------------------------------------
const BASE_FIELDS = ["headline", "subheadline", "body", "image"] as const;
const FIELD_KEYS = new Set<string>(BASE_FIELDS);
/** list name -> the field keys allowed inside that list's items */
const LIST_FIELDS = new Map<string, Set<string>>();
function collect(bodyFields: readonly { key: string }[], lists: readonly { key: string; fields: readonly { key: string }[] }[]) {
  for (const f of bodyFields) FIELD_KEYS.add(f.key);
  for (const l of lists) {
    const set = LIST_FIELDS.get(l.key) ?? new Set<string>();
    for (const f of l.fields) set.add(f.key);
    LIST_FIELDS.set(l.key, set);
  }
}
for (const specs of Object.values(SECTION_INVENTORY)) for (const s of specs) collect(s.bodyFields, s.lists);
for (const s of GLOBAL_SECTION_SPECS) collect(s.bodyFields, s.lists); // 17.10 10.4: the global header / footer fields (page key "global" is not an own key of the inventory)
for (const d of listBlockDefinitions()) collect(d.fields.bodyFields, d.fields.lists);

const LIST_FIELD_RE = /^list:([a-zA-Z][a-zA-Z0-9]{0,39}):(\d{1,2}):([a-zA-Z][a-zA-Z0-9]{0,39})$/;
/** True for a registry field name ("headline", "eyebrow", ...) or "list:<list>:<index>:<field>" with both names in the registry. */
export function isKnownFieldName(name: string): boolean {
  if (name.length > 120) return false;
  if (FIELD_KEYS.has(name) && !FORBIDDEN_KEYS.has(name)) return true;
  const m = LIST_FIELD_RE.exec(name);
  if (!m) return false;
  const fields = LIST_FIELDS.get(m[1]);
  return !!fields && fields.has(m[3]);
}
export function isKnownListName(name: string): boolean {
  return LIST_FIELDS.has(name) && !FORBIDDEN_KEYS.has(name);
}

// ---- primitives -------------------------------------------------------------------------------------------------------------------------------
const key = z.string().regex(KEY_RE).refine((s) => !FORBIDDEN_KEYS.has(s), "forbidden key");
const fieldName = z.string().max(120).refine(isKnownFieldName, "unknown field");
const listName = z.string().max(40).refine(isKnownListName, "unknown list");
const pageKey = z.enum(PAGE_KEYS);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const coord = int(-200_000, 2_000_000);
const size = int(0, 2_000_000);
const DEVICES = ["desktop", "tablet", "mobile"] as const;
const device = z.enum(DEVICES);
const LOCKED = ["categories", "products", "stats", "bundles"] as const;
const lockedKind = z.enum(LOCKED);
const buildId = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);
const CONTROL = /[\u0000-\u001f\u007f]/;
const href = z.string().max(MAX_HREF).refine((s) => !CONTROL.test(s), "control characters");
const textValue = z.string().max(MAX_TEXT_VALUE);

/** Closed list of theme tokens `apply-theme` may set (17.11), each with the value grammar it accepts. Nothing else is ever written to the canvas. */
export const THEME_COLOR_TOKENS = ["--primary", "--primary-foreground", "--secondary", "--secondary-foreground", "--accent", "--accent-foreground"] as const;
export const THEME_LENGTH_TOKENS = ["--radius"] as const;
export const THEME_COLOR_RE = /^#[0-9a-f]{6}$/;
export const THEME_LENGTH_RE = /^\d{1,3}(px|rem)$/;
export function isValidThemeVar(token: string, value: string): boolean {
  if ((THEME_COLOR_TOKENS as readonly string[]).includes(token)) return THEME_COLOR_RE.test(value);
  if ((THEME_LENGTH_TOKENS as readonly string[]).includes(token)) return THEME_LENGTH_RE.test(value);
  return false;
}
const themeVars = z
  .record(z.string(), z.string())
  .superRefine((o, ctx) => {
    const entries = Object.entries(o);
    if (entries.length === 0 || entries.length > THEME_COLOR_TOKENS.length + THEME_LENGTH_TOKENS.length) ctx.addIssue({ code: "custom", message: "bad token count" });
    for (const [k, v] of entries) if (!isValidThemeVar(k, v)) ctx.addIssue({ code: "custom", message: `bad theme token ${k}` });
  });

const selection = z.object({ sectionKey: key, field: fieldName.optional() }).strict();
const blockRect = z.object({ sectionKey: key, top: coord, left: coord, width: size, height: size }).strict();
const lockedRect = z.object({ locked: lockedKind, top: coord, left: coord, width: size, height: size }).strict();
const fieldRect = z.object({ sectionKey: key, field: fieldName, top: coord, left: coord, width: size, height: size }).strict();
/** 17.4 gap fix: a list item root (`data-cms-item`) of the SELECTED section; `index` is the stored item index, the same number list-item-focus uses. */
const itemRect = z.object({ sectionKey: key, list: listName, index: int(0, 99), top: coord, left: coord, width: size, height: size }).strict();

// ---- envelope ---------------------------------------------------------------------------------------------------------------------------------
function msg<T extends string, P extends z.ZodType>(type: T, payload: P) {
  return z.object({ v: z.literal(PROTOCOL_VERSION), id: z.string().regex(ID_RE), type: z.literal(type), payload }).strict();
}
const empty = z.object({}).strict();

// ---- canvas bridge -> editor ------------------------------------------------------------------------------------------------------------------
export const bridgeToEditorSchema = z.discriminatedUnion("type", [
  msg("hello", z.object({ protocolVersion: z.literal(PROTOCOL_VERSION), buildId, pageKey }).strict()),
  msg("ready", z.object({ pageKey }).strict()),
  msg(
    "rects",
    z
      .object({
        pageKey,
        scrollY: int(0, 5_000_000),
        docHeight: int(0, 5_000_000),
        viewport: z.object({ w: int(0, 20_000), h: int(0, 20_000) }).strict(),
        blocks: z.array(blockRect).max(60),
        locked: z.array(lockedRect).max(30),
        field: fieldRect.nullable(),
        // additive (17.4 gap fix): item rects of the selected section (list controls) and rects of fields the server rejected (red outline); trimmed first by fitRectsPayload
        items: z.array(itemRect).max(30).optional(),
        errors: z.array(fieldRect).max(8).optional(),
      })
      .strict(),
  ),
  msg("hover", z.object({ sectionKey: key.nullable(), field: fieldName.optional() }).strict()),
  msg(
    "select",
    z
      .object({ pageKey, sectionKey: key.optional(), field: fieldName.optional(), locked: lockedKind.optional() })
      .strict()
      .refine((p) => (p.sectionKey === undefined) !== (p.locked === undefined), "exactly one of sectionKey / locked")
      .refine((p) => p.field === undefined || p.sectionKey !== undefined, "field needs a section"),
  ),
  // 17.4 placeholders (the bridge does not emit them in step 4; the schema is here so the editor side is complete and tested)
  msg("text-edit", z.object({ sectionKey: key, field: fieldName, value: textValue }).strict()),
  msg("edit-commit", z.object({ sectionKey: key, field: fieldName, value: textValue }).strict()),
  // 17.4: an inline edit began / was cancelled (Esc). The canvas restores its own DOM; the editor only clears its transient preview.
  msg("edit-start", z.object({ sectionKey: key, field: fieldName, max: int(1, 20_000) }).strict()),
  msg("edit-cancel", z.object({ sectionKey: key, field: fieldName }).strict()),
  msg("list-item-focus", z.object({ sectionKey: key, listName, index: int(0, 99) }).strict()),
  msg("navigate-request", z.object({ href, kind: z.enum(["link", "form"]) }).strict()),
  msg("scroll", z.object({ y: int(0, 5_000_000) }).strict()),
  msg("measure-result", z.object({ sectionKey: key, width: size, height: size }).strict()),
  msg("error", z.object({ code: z.enum(["unsupported-page", "internal", "flood", "protocol-version", "unsupported"]) }).strict()),
]);

// ---- editor -> canvas bridge ------------------------------------------------------------------------------------------------------------------
export const editorToBridgeSchema = z.discriminatedUnion("type", [
  msg("init", z.object({ device, selection: selection.nullable(), readonly: z.boolean() }).strict()),
  msg("set-device", z.object({ width: int(240, 3840) }).strict()),
  msg("select", z.object({ sectionKey: key.nullable(), field: fieldName.optional() }).strict()),
  msg("scroll-to", z.object({ sectionKey: key }).strict()),
  msg("highlight", z.object({ sectionKey: key.nullable() }).strict()),
  msg("set-readonly", z.object({ readonly: z.boolean() }).strict()),
  msg("refresh", empty),
  msg("list-item-focus", z.object({ sectionKey: key, listName, index: int(0, 99) }).strict()),
  msg("measure-request", z.object({ sectionKey: key }).strict()),
  // 17.4: start inline editing of a field from the editor chrome (toolbar button); the bridge refuses locked / non-text / read-only fields.
  msg("edit-begin", z.object({ sectionKey: key, field: fieldName }).strict()),
  // 17.4 gap fix: the fields the server rejected on the last save; the bridge reports their rects (rects.errors) so the editor can outline them.
  msg("set-error-fields", z.object({ fields: z.array(z.object({ sectionKey: key, field: fieldName }).strict()).max(8) }).strict()),
  // 17.4 (B2): Markdown toolbar on the canvas: wrap the current selection of the field being edited in **...** / *...*, or turn it into [label](href). Markdown fields only.
  msg("edit-markdown", z.object({ format: z.enum(["bold", "italic", "link"]), href: href.optional() }).strict()),
  msg("apply-theme", z.object({ vars: themeVars }).strict()),
  // 17.4: instant optimistic text update (plain text only; the bridge never parses it as HTML). Step 4 validates it; the bridge applies it in 17.4.
  msg("apply-patch", z.object({ sectionKey: key, field: fieldName, value: textValue }).strict()),
]);

export type BridgeToEditorMessage = z.infer<typeof bridgeToEditorSchema>;
export type EditorToBridgeMessage = z.infer<typeof editorToBridgeSchema>;
export type BridgeMessageType = BridgeToEditorMessage["type"];
export type EditorMessageType = EditorToBridgeMessage["type"];
export type RectsPayload = Extract<BridgeToEditorMessage, { type: "rects" }>["payload"];

export const BRIDGE_TO_EDITOR_TYPES = bridgeToEditorSchema.options.map((o) => o.shape.type.value) as BridgeMessageType[];
export const EDITOR_TO_BRIDGE_TYPES = editorToBridgeSchema.options.map((o) => o.shape.type.value) as EditorMessageType[];

// ---- parsing ----------------------------------------------------------------------------------------------------------------------------------
export type RejectReason = "not-object" | "unsafe" | "too-large" | "version" | "invalid";
export type ParseResult<T> = { ok: true; msg: T } | { ok: false; reason: RejectReason; /** the foreign `v` when reason is "version" */ v?: number };

/** True when `x` is JSON-like plain data within the node/depth budget: no prototypes other than Object/null/Array, no forbidden keys, no accessors. */
export function isPlainData(x: unknown): boolean {
  let nodes = 0;
  const walk = (val: unknown, depth: number): boolean => {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) return false;
    if (val === null) return true;
    const t = typeof val;
    if (t === "string" || t === "boolean") return true;
    if (t === "number") return Number.isFinite(val as number);
    if (t !== "object") return false;
    if (Array.isArray(val)) {
      if (Object.getPrototypeOf(val) !== Array.prototype || val.length > 200) return false;
      for (let i = 0; i < val.length; i++) {
        const d = Object.getOwnPropertyDescriptor(val, i);
        if (!d || !("value" in d) || !walk(d.value, depth + 1)) return false;
      }
      return true;
    }
    const proto = Object.getPrototypeOf(val);
    if (proto !== Object.prototype && proto !== null) return false;
    const names = Reflect.ownKeys(val as object);
    if (names.length > 100) return false;
    for (const k of names) {
      if (typeof k !== "string" || FORBIDDEN_KEYS.has(k)) return false;
      const d = Object.getOwnPropertyDescriptor(val, k);
      if (!d || !("value" in d) || !d.enumerable || !walk(d.value, depth + 1)) return false;
    }
    return true;
  };
  return walk(x, 0);
}

function byteLength(x: unknown): number {
  try {
    const s = JSON.stringify(x);
    if (typeof s !== "string") return Infinity;
    return new TextEncoder().encode(s).length;
  } catch {
    return Infinity;
  }
}

function parseWith<S extends z.ZodType>(schema: S, data: unknown, rectsCap: boolean): ParseResult<z.infer<S>> {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { ok: false, reason: "not-object" };
  if (!isPlainData(data)) return { ok: false, reason: "unsafe" };
  const bytes = byteLength(data);
  if (bytes > MAX_MESSAGE_BYTES) return { ok: false, reason: "too-large" };
  const d = data as Record<string, unknown>;
  if (typeof d.v === "number" && d.v !== PROTOCOL_VERSION && typeof d.type === "string" && typeof d.id === "string") return { ok: false, reason: "version", v: d.v };
  if (rectsCap && d.type === "rects" && bytes > MAX_RECTS_BYTES) return { ok: false, reason: "too-large" };
  const r = schema.safeParse(data);
  return r.success ? { ok: true, msg: r.data } : { ok: false, reason: "invalid" };
}

/** Editor side: validate a message that claims to come from the canvas bridge. */
export function parseBridgeMessage(data: unknown): ParseResult<BridgeToEditorMessage> {
  return parseWith(bridgeToEditorSchema, data, true);
}
/** Canvas side: validate a message that claims to come from the editor. */
export function parseEditorMessage(data: unknown): ParseResult<EditorToBridgeMessage> {
  return parseWith(editorToBridgeSchema, data, true);
}

let counter = 0;
/** A short unique message id (not security relevant; ids only correlate request/response and log lines). */
export function newMessageId(): string {
  counter = (counter + 1) % 1_000_000_000;
  return `m${Date.now().toString(36)}${counter.toString(36)}`;
}
export function envelope<T extends string, P>(type: T, payload: P): { v: typeof PROTOCOL_VERSION; id: string; type: T; payload: P } {
  return { v: PROTOCOL_VERSION, id: newMessageId(), type, payload };
}
