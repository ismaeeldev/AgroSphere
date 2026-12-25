// F-3007: a paused-assistant warning whose e-mail failed gives its slot back, so the next attempt in the same period sends it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { warnOnce, type WarningStore, type WarningNotifier } from "../../lib/ai/byok/warnings";

// Mirrors the database store: claimNotify creates the row or claims an unsent one in a single step.
function memoryStore(): WarningStore {
  const rows = new Map<string, { notifiedAt: boolean }>();
  const key = (t: string, k: string, p: string) => `${t}|${k}|${p}`;
  return {
    async claim(t, k, p) {
      if (rows.has(key(t, k, p))) return false;
      rows.set(key(t, k, p), { notifiedAt: false });
      return true;
    },
    async claimNotify(t, k, p) {
      const r = rows.get(key(t, k, p));
      if (!r) {
        rows.set(key(t, k, p), { notifiedAt: true });
        return true;
      }
      if (r.notifiedAt) return false;
      r.notifiedAt = true;
      return true;
    },
    async releaseNotify(t, k, p) {
      const r = rows.get(key(t, k, p));
      if (r) r.notifiedAt = false;
    },
  };
}

test("a failed send is retried in the same period and then not repeated", async () => {
  const store = memoryStore();
  let sends = 0;
  let fail = true;
  const notifier: WarningNotifier = {
    async send() {
      sends++;
      if (fail) throw new Error("resend outage");
    },
  };
  assert.equal(await warnOnce("t1", "limit_100", "2026-11", {}, store, notifier), false);
  fail = false;
  assert.equal(await warnOnce("t1", "limit_100", "2026-11", {}, store, notifier), true);
  assert.equal(await warnOnce("t1", "limit_100", "2026-11", {}, store, notifier), false);
  assert.equal(sends, 2);
});
