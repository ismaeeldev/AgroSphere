import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// D-011: Esc on the Add Officer dialog left focus on <body> (live). The dialog's search input autofocuses on mount, so the primitive cannot
// restore focus to the opener; the opener ref is now passed as finalFocus.
const dlg = readFileSync("components/dashboard/agents/AddOfficerDialog.tsx", "utf8");
const list = readFileSync("components/dashboard/agents/AgentsListClient.tsx", "utf8");
assert.match(dlg, /returnFocusRef\?: React\.RefObject<HTMLElement \| null>/);
assert.match(dlg, /<DialogContent className="max-w-lg" finalFocus=\{returnFocusRef\}>/);
assert.match(list, /const addButtonRef = useRef<HTMLButtonElement>\(null\)/);
assert.match(list, /<Button ref=\{addButtonRef\} onClick=\{\(\) => setAddOpen\(true\)\}/);
assert.match(list, /<AddOfficerDialog returnFocusRef=\{addButtonRef\}/);
console.log("audit-d3-add-officer-focus OK");
