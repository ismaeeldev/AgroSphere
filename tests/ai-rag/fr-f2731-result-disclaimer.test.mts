// F-2731: the diagnosis disclaimer is part of the treatment card of every result (both result kinds render <Treatment>).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const s = readFileSync(new URL("../../components/storefront/diagnose/DiagnoseResult.tsx", import.meta.url), "utf8");
test("disclaimer inside Treatment, and every result renders Treatment", () => {
  const t = s.slice(s.indexOf("function Treatment"), s.indexOf("function ProductCard"));
  assert.ok(t.includes("DIAGNOSIS_DISCLAIMER_TEXT") && t.includes("diagnosis-result-disclaimer"));
  assert.ok((s.match(/<Treatment t=\{result\.treatment\} \/>/g) ?? []).length >= 2);
});
