// F-240: a question that asks for an amount, rate or mix of a product. For these the answer is held back until its numbers have been
// checked against the cited sources, instead of streaming first and apologising afterwards.
const DOSE_RE = /\b(dose|dosage|dosing|rate|how much|how many (ml|l|litres?|liters?|grams?|kg)|mix(ing)?|dilut\w*|concentration|per (acre|hectare|ha|litre|liter|tank|bigha)|spray(ing)? (rate|schedule)|apply|application|quantity of)\b|\b\d+(\.\d+)?\s?(ml|l|litres?|liters?|g|gm|grams?|kg)\b/i;
/** F-3331: fixed caution added in code (not left to the model) to any answer that states an amount of product. */
export const DOSE_FOOTER = "\n\nCheck the product label and ask a field officer or licensed applicator before you apply.";
const AMOUNT_IN_ANSWER_RE = /\d(?:[.,]\d+)?\s?(?:ml|cc|mg|g|gm|grams?|kg|l|litres?|liters?|tbsp)\b(?:\s?(?:\/|per)\s?(?:l|litre|liter|acre|ha|hectare|tank|kg|bigha|kanal|marla)\b)?/i;
export function needsDoseFooter(answer: string): boolean {
  return !answer.includes(DOSE_FOOTER.trim()) && AMOUNT_IN_ANSWER_RE.test(answer);
}
export function isDoseQuestion(message: string): boolean {
  return DOSE_RE.test(message);
}
