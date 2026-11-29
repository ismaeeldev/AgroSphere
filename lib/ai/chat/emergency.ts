// F-3300: a farmer describing a poisoning / exposure emergency must get emergency guidance IMMEDIATELY, from fixed text:
// never the "no documents" fallback, never a model guess, never blocked by the tenant's daily AI cap (no paid call is made).
//
// Scope and limits (stated, not hidden): English phrases only for now, deliberately narrow (high-signal exposure words) so that
// ordinary questions ("how long before cattle can drink the water?") are NOT treated as emergencies. A missed emergency still
// reaches the model, whose prompt carries the same rule (see prompt.ts SAFETY RULES).
const EXPOSURE_WORDS =
  /\b(swallow(?:ed|ing)?|drank|ingest(?:ed|ion)?|inhal(?:e|ed|ation)|poison(?:ed|ing)?|overdos(?:e|ed)|unconscious|convulsion(?:s)?|seizure(?:s)?|licked)\b/i;
const BODY_CONTACT = /\b(?:in|into|on)\s+(?:my|his|her|their|the|our)\s+(?:eyes?|mouth|skin|face)\b/i;
const BREATHING = /\b(?:can'?t|cannot|can not|difficulty|trouble)\s+breath(?:e|ing)\b/i;

export function detectEmergency(message: string): boolean {
  if (typeof message !== "string" || message.length === 0 || message.length > 4000) return false;
  return EXPOSURE_WORDS.test(message) || BODY_CONTACT.test(message) || BREATHING.test(message);
}

export const EMERGENCY_REPLY =
  "This sounds like an emergency. Please stop and call your local emergency number or a poison information centre right now - do not wait for this chat. " +
  "Keep the product container or label with you so you can show them the product name. " +
  "If someone has swallowed the product, or it is in their eyes or on their skin, follow the first-aid instructions on the label and what the emergency service tells you. " +
  "Keep children and animals away from the product.";
