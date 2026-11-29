// Closing pass F (item 2): when retrieval returns ZERO chunks the model would answer from its own knowledge, which is a hallucination risk for
// agrochemical questions. Greetings / thanks / goodbyes still go to the model (it answers them from the persona prompt); EVERYTHING ELSE is an
// information question and gets the deterministic not-found reply with no model call. Deliberately conservative: anything not clearly small talk is
// treated as a question (a false "not found" is safe; a hallucinated dose is not).

const SMALL_TALK: RegExp[] = [
  /^(hi+|hello+|hey+|hiya|yo|howdy|good\s+(morning|afternoon|evening|day)|greetings|salam|assalam(u)?\s*(o)?\s*alaikum|namaste|hola|bonjour)(\s+(there|team|all|everyone|sir|madam))?$/,
  /^(thanks?|thank\s*you(\s+(so|very)\s+much)?|thx|ty|many\s+thanks|cheers|much\s+appreciated|shukriya|dhanyavad)(\s+(a\s+lot|so\s+much|again))?$/,
  /^(ok(ay)?|cool|great|nice|got\s+it|understood|alright|sounds\s+good|perfect|awesome|fine)$/,
  /^(bye+|goodbye|good\s*night|see\s+(you|ya)(\s+(later|soon))?|take\s+care|ttyl)$/,
  /^(how\s+are\s+you|how\s+are\s+you\s+doing|how('s|\s+is)\s+it\s+going|what'?s\s+up|sup)$/,
  /^(who\s+are\s+you|what\s+are\s+you|what\s+can\s+you\s+do|what\s+do\s+you\s+do|help|help\s+me|can\s+you\s+help(\s+me)?)$/,
];

/** F-2705: greetings and thanks typed in Urdu / Hindi / Punjabi script (the Latin patterns above do not see them). */
const SCRIPT_SMALL_TALK: RegExp[] = [
  /^(السلام\s*علیکم|سلام|سلام\s*علیکم|ہیلو|ہائے|شکریہ|شکریہ\s*جی|آپ\s*کا\s*شکریہ|بہت\s*شکریہ|ٹھیک\s*ہے|خدا\s*حافظ|اللہ\s*حافظ|جی\s*ہاں|مہربانی)$/,
  /^(नमस्ते|नमस्कार|धन्यवाद|शुक्रिया|अलविदा)$/,
  /^(ਸਤ\s*ਸ੍ਰੀ\s*ਅਕਾਲ|ਸ਼ੁਕਰੀਆ|ਧੰਨਵਾਦ|ਰੱਬ\s*ਰਾਖਾ)$/,
];

/** True for a short greeting / thanks / goodbye / identity message. Pure; never throws. */
export function isSmallTalk(message: string): boolean {
  const norm = message
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(.)\1{2,}/g, "$1$1"); // "heyyyyy" -> "heyy"
  if (!norm || norm.length > 60) return false;
  if (SCRIPT_SMALL_TALK.some((re) => re.test(norm))) return true;
  const squeezed = norm.replace(/\b(\w+?)(\w)\2+\b/g, "$1$2");
  return SMALL_TALK.some((re) => re.test(norm) || re.test(squeezed));
}

/** True when zero retrieved chunks should end in the deterministic not-found reply (an information question, not small talk). */
export function shouldShortCircuitNoContext(message: string, retrievedCount: number): boolean {
  return retrievedCount === 0 && !isSmallTalk(message);
}
