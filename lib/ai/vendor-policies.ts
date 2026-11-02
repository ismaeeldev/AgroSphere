import { AI_POLICIES, type AiPolicy } from "@/lib/ai/resilience";

// One circuit-breaker key PER vendor use, so e.g. an embeddings outage cannot trip the chat breaker.
// Clones of the shared AI_POLICIES entries with the breaker key overridden. AiPolicy.vendor is a closed union
// in the shared helper, but the key is only ever used as a string (breaker map + error label), so we widen it here.
const withKey = (base: AiPolicy, key: string): AiPolicy => ({ ...base, vendor: key as AiPolicy["vendor"] });

export const BREAKER_KEYS = {
  embeddings: "openai-embeddings",
  chat: "openai-chat",
  moderation: "openai-moderation",
  anthropic: "anthropic-chat",
  kindwise: "kindwise",
  cloudinary: "cloudinary",
} as const;

export const VENDOR_POLICIES = {
  embeddings: withKey(AI_POLICIES.openaiEmbeddings, BREAKER_KEYS.embeddings),
  chat: withKey(AI_POLICIES.chatCompletion, BREAKER_KEYS.chat),
  anthropicChat: withKey(AI_POLICIES.chatFallbackAnthropic, BREAKER_KEYS.anthropic),
  moderation: withKey(AI_POLICIES.moderation, BREAKER_KEYS.moderation),
  kindwise: withKey(AI_POLICIES.kindwise, BREAKER_KEYS.kindwise),
  cloudinary: withKey(AI_POLICIES.cloudinaryUpload, BREAKER_KEYS.cloudinary),
} as const;
