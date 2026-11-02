import { classifyContent as realClassify } from "@/lib/moderation/classify-content";
import {
  ASSISTANT_NAME_MAX_CHARS,
  CHAT_TONES,
  PREFIX_FLAGGED_MESSAGE,
  PREFIX_MAX_CHARS,
  type ChatTone,
} from "./constants";

export interface PersonaInput {
  chatbotEnabled: boolean;
  chatAssistantName: string | null;
  chatTone: ChatTone;
  chatSystemPromptPrefix: string | null;
}

export type PersonaParse =
  | { ok: true; data: PersonaInput }
  | { ok: false; field: string; message: string };

/** Server-authoritative validation (the dashboard's live counter is only a convenience). */
export function parsePersonaInput(raw: unknown): PersonaParse {
  if (!raw || typeof raw !== "object") return { ok: false, field: "body", message: "Invalid request." };
  const b = raw as Record<string, unknown>;
  if (typeof b.chatbotEnabled !== "boolean")
    return { ok: false, field: "chatbotEnabled", message: "chatbotEnabled must be true or false." };

  const nameRaw = b.chatAssistantName ?? "";
  if (typeof nameRaw !== "string") return { ok: false, field: "chatAssistantName", message: "Assistant name must be text." };
  const name = nameRaw.trim();
  if (name.length > ASSISTANT_NAME_MAX_CHARS)
    return {
      ok: false,
      field: "chatAssistantName",
      message: `Assistant name must be at most ${ASSISTANT_NAME_MAX_CHARS} characters.`,
    };

  const tone = b.chatTone;
  if (typeof tone !== "string" || !CHAT_TONES.some((t) => t.value === tone))
    return { ok: false, field: "chatTone", message: "Choose Friendly, Professional or Technical." };

  const prefixRaw = b.chatSystemPromptPrefix ?? "";
  if (typeof prefixRaw !== "string")
    return { ok: false, field: "chatSystemPromptPrefix", message: "Instructions must be text." };
  // Length is measured on the raw string (what the textarea counter shows), not the trimmed one.
  if (prefixRaw.length > PREFIX_MAX_CHARS)
    return {
      ok: false,
      field: "chatSystemPromptPrefix",
      message: `Custom instructions must be at most ${PREFIX_MAX_CHARS.toLocaleString("en-US")} characters.`,
    };
  const prefix = prefixRaw.trim();

  return {
    ok: true,
    data: {
      chatbotEnabled: b.chatbotEnabled,
      chatAssistantName: name || null,
      chatTone: tone as ChatTone,
      chatSystemPromptPrefix: prefix || null,
    },
  };
}

export type PersonaGateResult = { ok: true } | { ok: false; field: string; message: string };

/**
 * Safety-scan gate run BEFORE the save. Both free-text fields go through the same classifier as
 * documents (context "system_prompt"). `classify` is injectable for tests; defaults to Module 11.4's export.
 * A classifier that throws FAILS CLOSED (the save is refused) rather than letting unscanned text through.
 */
export async function scanPersonaText(
  data: PersonaInput,
  classify: typeof realClassify = realClassify,
): Promise<PersonaGateResult> {
  const texts: Array<[string, string | null]> = [
    ["chatSystemPromptPrefix", data.chatSystemPromptPrefix],
    ["chatAssistantName", data.chatAssistantName],
  ];
  for (const [field, text] of texts) {
    if (!text) continue;
    try {
      const r = await classify(text, "system_prompt");
      if (r.flagged) return { ok: false, field, message: PREFIX_FLAGGED_MESSAGE };
    } catch (err) {
      console.error("[chat-settings] classifyContent failed; refusing save", err);
      return { ok: false, field, message: PREFIX_FLAGGED_MESSAGE };
    }
  }
  return { ok: true };
}
