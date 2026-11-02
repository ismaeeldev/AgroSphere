// Module 11.2 - pure constants for the AI chatbot. No server-only imports: shared by the route,
// the dashboard settings form (live counter), the widget and the unit tests.

/** The seeded DEFAULT base prompt, character-for-character the string that was hardcoded in the
 *  temporary app/api/chat/route.ts (flagged by Module 9.6 / SRS 3.10.6 cleanup step c). */
export const BASE_SYSTEM_PROMPT =
  "You are AgroSphere AI, a professional agricultural assistant. You help farmers with crop diagnosis, pesticide recommendations, and smart farming advice. Be professional, concise, and helpful.";

/** The customer-facing disclaimer shown in the first-open overlay (spec, verbatim). */
export const CHAT_DISCLAIMER_TEXT =
  "AgroSphere AI provides general information based on this company's documents and is not a substitute for professional agronomic advice \u2014 consult a licensed applicator or field officer before applying any product";

export const NO_GROUNDED_ANSWER_TEXT = "I don't have specific information about that in our documents";

export const CHAT_TONES = [
  { label: "Friendly", value: "friendly" },
  { label: "Professional", value: "professional" },
  { label: "Technical", value: "technical" },
] as const;
export type ChatTone = (typeof CHAT_TONES)[number]["value"];
export const DEFAULT_CHAT_TONE: ChatTone = "friendly";

export const PREFIX_MAX_CHARS = 2000;
export const ASSISTANT_NAME_MAX_CHARS = 60;
export const MESSAGE_MAX_CHARS = 1000;

export const PREFIX_FLAGGED_MESSAGE =
  "This content couldn't be saved \u2014 it may contain instructions our safety review doesn't allow. Contact support if you believe this is an error.";

/** Per-session throttle: SESSION_MAX messages per SESSION_WINDOW_SECONDS, keyed ratelimit:ai-chat:{userId|anonymousId}. */
export const SESSION_MAX_MESSAGES = 6;
export const SESSION_WINDOW_SECONDS = 30;
/** The client's fixed cooldown after a throttle response (>= the window, so it never re-hits it). */
export const SESSION_COOLDOWN_SECONDS = 30;
export const RATE_LIMIT_KEY_PREFIX = "ratelimit:ai-chat:";

export const THROTTLE_MESSAGE = "You've sent a lot of messages \u2014 please wait a moment";
export const DAILY_CAP_MESSAGE = "Daily limit reached, try again tomorrow";
export const LLM_ERROR_MESSAGE = "Something went wrong \u2014 please try again.";

export const RETRIEVAL_TOP_K = 4;
/** Cosine similarity floor (1 - cosine distance). Below it a chunk counts as "not relevant". */
export const RETRIEVAL_MIN_SIMILARITY = 0.3;
export const HISTORY_TURNS = 6;
export const ESTIMATED_CHAT_COST_USD = 0.002;

export const EMBEDDING_MODEL = "text-embedding-3-small";
