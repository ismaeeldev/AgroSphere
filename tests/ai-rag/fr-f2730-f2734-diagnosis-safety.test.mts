// F-2730 + F-2734 regression: diagnosis safety.
//  - below the confidence floor no treatment advice of any kind is returned;
//  - bacterial and viral conditions never get a default (fungicide) product recommendation.
// Run: npx tsx tests/ai-rag/fr-f2730-f2734-diagnosis-safety.test.mts
import { readFileSync } from "node:fs";
import { DISEASE_CATEGORIES, hasDefaultProductMatch } from "../../lib/diagnosis/categories";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("viral mosaic gets no default product", !hasDefaultProductMatch("viral_mosaic"));
check("bacterial spot gets no default product", !hasDefaultProductMatch("bacterial_spot"));
check("bacterial wilt gets no default product", !hasDefaultProductMatch("bacterial_wilt"));
for (const id of ["fungal_rust", "fungal_blight", "fungal_mildew", "pest_insect", "pest_mite", "weed_broadleaf", "nutrient_deficiency"]) {
  check(`${id} still gets default products`, hasDefaultProductMatch(id));
}
check("an unrecognised category still follows the old path (store rules decide)", hasDefaultProductMatch("unknown") && hasDefaultProductMatch(null));
check("every category id is known to the table", DISEASE_CATEGORIES.every((c) => typeof c.id === "string" && c.id.length > 0));

const match = readFileSync("lib/diagnosis/match.ts", "utf8");
check("match.ts returns early before the default role-tag query", match.indexOf("hasDefaultProductMatch(categoryId)") > 0 && match.indexOf("hasDefaultProductMatch(categoryId)") < match.indexOf("const roleTag = defaultRoleTagFor"));
check("store override rules are still evaluated first", match.indexOf("rule?.overrideProductId") < match.indexOf("hasDefaultProductMatch(categoryId)"));

const service = readFileSync("lib/diagnosis/service.ts", "utf8");
const below = service.slice(service.indexOf("const body: DiagnosisBelowResponse"), service.indexOf("return { httpStatus: 200, body };"));
check("below-floor body returns the EMPTY treatment", /treatment: EMPTY_TREATMENT/.test(below));
check("below-floor body no longer returns Kindwise's treatment", !/result\.treatment/.test(below));
check("EMPTY_TREATMENT carries no advice", /EMPTY_TREATMENT[^=]*=\s*\{ description: null, chemical: \[\], biological: \[\], prevention: \[\] \}/.test(service));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
