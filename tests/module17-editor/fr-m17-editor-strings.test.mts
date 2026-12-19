// Module 17.2 / 17.16 section 9: every string id used in the codebase exists in lib/editor/strings.ts, and every id in the dictionary is used.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { STRINGS, t } from "../../lib/editor/strings.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const EDITOR_DIRS = ["components/dashboard/editor", "app/(editor)", "lib/editor", "stores"];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts)$/.test(name)) out.push(p);
  }
  return out;
}
const files = EDITOR_DIRS.flatMap((d) => walk(join(ROOT, d)));
const sources = files.filter((f) => !/[\\/]strings\.ts$/.test(f)).map((f) => readFileSync(f, "utf8"));
const all = sources.join("\n");

test("every t('id') call and every StringId-typed literal refers to an existing id", () => {
  const ids = new Set(Object.keys(STRINGS));
  const used = [...all.matchAll(/\bt\(\s*"([a-z0-9.]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 50, "expected many t() calls");
  for (const id of used) assert.ok(ids.has(id), `unknown string id: ${id}`);
  // ids referenced as typed object values (labels in tables, shortcuts, tabs)
  const typed = [...all.matchAll(/label(?:Id)?:\s*"((?:shell|sc|publish|save|locked|delete)\.[a-zA-Z0-9.]+)"/g)].map((m) => m[1]);
  for (const id of typed) assert.ok(ids.has(id), `unknown string id: ${id}`);
});

test("every id in the dictionary is referenced somewhere in the editor code (no dead copy)", () => {
  const dead = Object.keys(STRINGS).filter((id) => !all.includes(`"${id}"`));
  assert.deepEqual(dead, [], `unused string ids: ${dead.join(", ")}`);
});

test("copy rules: no exclamation marks, no banned words, ids are unique and non-empty", () => {
  for (const [id, text] of Object.entries(STRINGS)) {
    assert.ok(text.trim().length > 0, id);
    assert.ok(!text.includes("!"), `${id} has an exclamation mark`);
    assert.ok(!/\b(block|node|payload|token|iframe)s?\b/i.test(text), `${id} uses a banned word`);
    assert.ok(!/^ok$/i.test(text.trim()), `${id} is a bare OK`);
  }
});

test("the 20 key strings of 17.16 section 9 are verbatim", () => {
  assert.equal(t("publish.title"), "Publish this page?");
  assert.equal(t("publish.body"), "Visitors will see these changes in about a minute.");
  assert.equal(t("publish.confirm"), "Publish now");
  assert.equal(t("publish.success"), "Published. Your page is live.");
  assert.equal(t("publish.failed"), "We couldn't publish. Your changes are safe and nothing changed on your store. Please try again.");
  assert.equal(t("discard.title"), "Discard all changes?");
  assert.equal(t("discard.toast"), "Changes discarded.");
  assert.equal(t("conflict.title"), "Someone else changed this page");
  assert.equal(t("conflict.body", { name: "Ali", time: "14:32" }), "Ali saved changes at 14:32 while you were editing.");
  assert.equal(t("offline.chip"), "Offline. Your changes are kept on this device.");
  assert.equal(t("save.error"), "We couldn't save just now. Your changes are kept on this device and we'll try again.");
  assert.equal(t("save.retrying"), "Not saved yet. Retrying…");
  assert.equal(t("locked.title"), "Why can't I edit this?");
  assert.equal(t("delete.title"), "Delete this section?");
  assert.equal(t("delete.toast"), "Section deleted.");
  assert.equal(t("delete.coreRefused"), "This section is part of your page and can't be deleted. You can hide it instead.");
  assert.equal(t("restore.body", { date: "5 May" }), "Your current page will be replaced by the version from 5 May. Your unpublished changes will be replaced.");
  assert.equal(t("session.title"), "Your session ended");
  assert.equal(t("leave.title"), "You have changes that haven't saved yet.");
  assert.equal(t("small.title"), "Use a larger screen to edit your store");
  assert.equal(t("small.body"), "The editor works best on a laptop or tablet. Your store looks great on phones.");
  assert.equal(t("limit.near", { n: 7 }), "7 characters left");
  assert.equal(t("limit.reached"), "That's the longest this can be.");
  assert.equal(t("alt.missing"), "This image has no description. Add one so people using screen readers know what it shows.");
});
