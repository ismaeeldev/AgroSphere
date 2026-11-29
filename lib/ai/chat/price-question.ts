// F-2709: the plain chatbot answers from uploaded documents, and documents go out of date. A price or stock question must come from the live
// catalogue (the product page / checkout), so the plain pipeline does not quote a document figure: it points the farmer to the product page.
const PRICE_STOCK_RE = /\b(price|prices|pricing|priced|in stock|out of stock|stock level|how many (are )?(left|in stock)|availability|available|do you have)\b/i;

/** True for a question about the current price, stock or availability of a product. Pure. */
export function isPriceOrStockQuestion(message: string): boolean {
  return PRICE_STOCK_RE.test(message);
}

/** Fixed reply for a price/stock question in the plain pipeline (no model call, no document figures). */
export const PRICE_STOCK_REPLY =
  "Prices and stock change often, so I cannot confirm them from my documents. Open the product page in the store to see the current price and whether it is in stock, and it will be the same at checkout.";
