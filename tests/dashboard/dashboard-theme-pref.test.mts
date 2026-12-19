import assert from "node:assert/strict";
import { DASH_THEME_COOKIE, DASH_THEME_SCRIPT, parseDashTheme } from "../../lib/dashboard/theme-pref";

const t = (n: string, f: () => void) => { f(); console.log("ok ", n); };
t("parse defaults to system", () => {
  assert.equal(parseDashTheme(undefined), "system");
  assert.equal(parseDashTheme("evil"), "system");
  assert.equal(parseDashTheme("dark"), "dark");
  assert.equal(parseDashTheme("light"), "light");
});
t("pre-paint script reads the cookie and toggles html.dark", () => {
  assert.ok(DASH_THEME_SCRIPT.includes(DASH_THEME_COOKIE));
  assert.ok(DASH_THEME_SCRIPT.includes('classList.toggle("dark"'));
});
