// Cross-process semaphore so at most TWO Chromium instances run at a time (RAM is limited).
// Usage in a Playwright script:
//   const { withBrowserLock } = require("<this file>");
//   await withBrowserLock(async () => { const browser = await chromium.launch(); ... await browser.close(); });
const fs = require("fs");
const path = require("path");
const LOCKS = [path.join(__dirname, ".browser.lock"), path.join(__dirname, ".browser.lock2")];
const STALE_MS = 6 * 60 * 1000; // a script holding a slot longer than this is considered dead
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function acquire(maxWaitMs = 20 * 60 * 1000) {
  const start = Date.now();
  for (;;) {
    for (const lock of LOCKS) {
      try {
        fs.mkdirSync(lock);
        fs.writeFileSync(path.join(lock, "owner"), String(process.pid) + " " + Date.now());
        return lock;
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        try {
          const age = Date.now() - fs.statSync(lock).mtimeMs;
          if (age > STALE_MS) fs.rmSync(lock, { recursive: true, force: true });
        } catch {}
      }
    }
    if (Date.now() - start > maxWaitMs) throw new Error("browser lock wait timeout");
    await sleep(1500 + Math.floor(Math.random() * 1500));
  }
}
function release(lock) { try { fs.rmSync(lock, { recursive: true, force: true }); } catch {} }

async function withBrowserLock(fn) {
  const lock = await acquire();
  const onExit = () => release(lock);
  process.on("exit", onExit);
  process.on("SIGINT", () => { release(lock); process.exit(1); });
  try { return await fn(); } finally { release(lock); process.off("exit", onExit); }
}
module.exports = { withBrowserLock };
