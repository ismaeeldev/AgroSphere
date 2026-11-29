// F-2774: a short follow-up ("and for 2 acres?") means nothing on its own, so the retrieval query carries the farmer's previous question.
// Long messages are self-contained and are searched as typed. Pure.
export const FOLLOW_UP_MAX_CHARS = 120;

export function followUpQuery(message: string, prior: readonly { role: string; content: string }[]): string {
  if (message.length > FOLLOW_UP_MAX_CHARS) return message;
  const lastUser = [...prior].reverse().find((m) => m.role === "user");
  if (!lastUser || !lastUser.content.trim()) return message;
  return `${lastUser.content.trim()}\n${message}`;
}
